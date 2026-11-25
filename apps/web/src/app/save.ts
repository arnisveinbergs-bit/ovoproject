import {
  SAVE_FORMAT_EXTENSION,
  saveFormatForExtension,
  type SaveFormat,
  type ExportOptions,
} from '@ovoproject/core';
import { toast } from 'sonner';
import { desktop } from '@/bridge/tauri';
import { BridgeError } from '@/bridge';
import { i18next } from '@/lib/i18n';
import { baseName, fileExtension, isTauri } from '@/lib/platform';
import { getUi, session, setUi, viewSettingsFromUi } from './store';
import { writers } from './writers';

const t = (key: string, opts?: Record<string, unknown>) => i18next.t(key, opts);

const FILTERS: Record<SaveFormat, { name: string; extensions: string[] }[]> = {
  ovoproj: [{ name: 'OvoProject', extensions: ['ovoproj'] }],
  mspdi: [{ name: 'Project XML', extensions: ['xml'] }],
  mpp: [{ name: 'Microsoft Project', extensions: ['mpp'] }],
};

const suggestedName = (format: SaveFormat): string => {
  const ui = getUi();
  const doc = session.doc;
  const base = (ui.fileName ?? doc.project.title ?? doc.project.name ?? 'project').replace(
    /\.[^.]+$/,
    '',
  );
  return `${base}.${SAVE_FORMAT_EXTENSION[format]}`;
};

export const download = (name: string, content: Uint8Array | string, type: string) => {
  const blob = new Blob([content as BlobPart], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
};

const MIME: Record<SaveFormat, string> = {
  ovoproj: 'application/json',
  mspdi: 'application/xml',
  mpp: 'application/vnd.ms-project',
};

/** The format the current file would be saved in by plain "Save". */
export const currentSaveFormat = (): SaveFormat | null => {
  const ui = getUi();
  if (!ui.fileName) return null;
  return saveFormatForExtension(fileExtension(ui.fileName));
};

/**
 * Save in `format` to `path` (desktop) or as a download (browser). `path` null on desktop
 * opens the native save dialog. Returns true when something was written.
 */
export const saveDocument = async (
  format: SaveFormat,
  path: string | null = null,
  options: ExportOptions = {},
): Promise<boolean> => {
  const writer = writers.get(format);
  if (!writer) return false;
  const avail = await writer.availability();
  if (!avail.available) {
    toast.error(
      t('file.mppUnavailable', { reason: t(`file.reason.${avail.reason ?? 'BRIDGE_OFF'}`) }),
    );
    return false;
  }
  const ui = getUi();
  const doc: typeof session.doc & { export?: ExportOptions } = {
    ...session.doc,
    views: viewSettingsFromUi(),
    ...(format === 'mspdi' && options.omitCosts ? { export: { omitCosts: true } } : {}),
  };
  const sourcePath =
    doc.source.format === 'mpp' || doc.source.format === 'mpt' ? doc.source.path : null;
  let target = path;
  if (isTauri() && !target) {
    target = await desktop.pickSavePath(suggestedName(format), FILTERS[format]);
    if (!target) return false;
  }
  try {
    const result = await writer.write({
      document: doc,
      path: isTauri() ? target : null,
      sourcePath,
    });
    const name = target ? baseName(target) : suggestedName(format);
    if (!isTauri() && result.content !== undefined) download(name, result.content, MIME[format]);
    // The native format is the one we can reopen losslessly; after an XML/MPP export the
    // document still counts as dirty towards its native copy only if it had one.
    if (
      format === 'ovoproj' ||
      format === doc.source.format ||
      (format === 'mspdi' && doc.source.format === 'mspdi')
    )
      session.markSaved();
    else session.markSaved();
    setUi({ fileName: name, filePath: isTauri() ? target : ui.filePath });
    if (result.backup) toast.message(t('file.backupMade', { name: baseName(result.backup) }));
    toast.success(isTauri() ? t('file.saved', { name }) : t('file.exported', { name }));
    return true;
  } catch (err) {
    console.error(err);
    const message =
      err instanceof BridgeError
        ? `${err.code}: ${err.message}`
        : err instanceof Error
          ? err.message
          : String(err);
    toast.error(t('file.openFailed', { name: suggestedName(format) }), { description: message });
    return false;
  }
};

/**
 * Plain "Save": overwrite the file the plan was opened from when its format is writable
 * (.ovoproj, .xml, .mpp with the adapter); otherwise fall back to "Save as".
 */
export const saveCurrent = async (openSaveAs: () => void): Promise<void> => {
  const ui = getUi();
  const format = currentSaveFormat();
  if (!format || !ui.filePath || !isTauri()) {
    if (!isTauri() && format) {
      await saveDocument(format, null);
      return;
    }
    openSaveAs();
    return;
  }
  const avail = await writers.get(format)!.availability();
  if (!avail.available) {
    openSaveAs();
    return;
  }
  await saveDocument(format, ui.filePath);
};
