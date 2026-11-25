import * as Dialog from '@radix-ui/react-dialog';
import type { DisplayRow } from '@ovoproject/core';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { exportCsv, exportXlsx } from '@/app/export';
import { download } from '@/app/save';
import { getUi, session } from '@/app/store';
import { desktop } from '@/bridge/tauri';
import { currentLocale } from '@/lib/i18n';
import { isTauri } from '@/lib/platform';
import { Button } from '@/ui/button';

const input = 'h-8 w-full rounded-md border border-border bg-surface px-2 text-sm';

const baseName = () => {
  const ui = getUi();
  return (
    ui.fileName ??
    session.doc.project.title ??
    session.doc.project.name ??
    'project'
  ).replace(/\.[^.]+$/, '');
};

const saveBytes = async (
  name: string,
  bytes: Uint8Array | string,
  mime: string,
  ext: string,
): Promise<string | null> => {
  if (isTauri()) {
    const path = await desktop.pickSavePath(name, [{ name: ext.toUpperCase(), extensions: [ext] }]);
    if (!path) return null;
    if (typeof bytes === 'string') await desktop.writeTextFile(path, bytes);
    else await desktop.writeBinaryFile(path, bytes);
    return path.split(/[\\/]/).pop() ?? path;
  }
  download(name, bytes, mime);
  return name;
};

/** Excel / CSV export of the current table (visible columns, current filter/sort/group). */
export const ExportDialog = ({
  kind,
  open,
  onOpenChange,
  rows,
  columns,
}: {
  kind: 'excel' | 'csv';
  open: boolean;
  onOpenChange: (o: boolean) => void;
  rows: DisplayRow[];
  columns: string[];
}) => {
  const { t } = useTranslation('output');
  const locale = currentLocale();
  const [withResources, setWithResources] = useState(true);
  const [separator, setSeparator] = useState<string>(locale === 'en' ? ',' : ';');
  const [busy, setBusy] = useState(false);
  const dataRows = rows.filter((r) => r.kind === 'group' || !r.task.blank);

  const run = async () => {
    setBusy(true);
    try {
      const exp = { columns, rows: dataRows, baselineIndex: getUi().baselineIndex };
      const name =
        kind === 'excel'
          ? await saveBytes(
              `${baseName()}.xlsx`,
              exportXlsx(session.doc, locale, exp, withResources),
              'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
              'xlsx',
            )
          : await saveBytes(
              `${baseName()}.csv`,
              exportCsv(session.doc, locale, exp, separator === 'tab' ? '\t' : separator),
              'text/csv',
              'csv',
            );
      if (name) {
        toast.success(t('export.done', { rows: dataRows.length, name }));
        onOpenChange(false);
      }
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-black/40" />
        <Dialog.Content className="fixed left-1/2 top-1/2 z-50 w-[460px] max-w-[95vw] -translate-x-1/2 -translate-y-1/2 rounded-lg border bg-surface p-5 shadow-panel">
          <Dialog.Title className="text-base font-semibold">
            {kind === 'excel' ? t('export.excelTitle') : t('export.csvTitle')}
          </Dialog.Title>
          <Dialog.Description className="mt-1 text-sm text-fg-muted">
            {t('export.hint')}
          </Dialog.Description>
          <div className="mt-4 flex flex-col gap-3 text-sm">
            <div className="text-fg-muted">{t('export.scopeTable', { rows: dataRows.length })}</div>
            {kind === 'excel' ? (
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={withResources}
                  onChange={(e) => setWithResources(e.target.checked)}
                />
                {t('export.includeResources')}
              </label>
            ) : (
              <label className="flex flex-col gap-1">
                <span className="text-fg-muted">{t('export.separator')}</span>
                <select
                  className={input}
                  value={separator}
                  onChange={(e) => setSeparator(e.target.value)}
                >
                  <option value=",">{t('export.separatorComma')}</option>
                  <option value=";">{t('export.separatorSemicolon')}</option>
                  <option value="tab">{t('export.separatorTab')}</option>
                </select>
              </label>
            )}
          </div>
          <div className="mt-5 flex justify-end gap-2">
            <Dialog.Close asChild>
              <Button variant="outline">{t('common:action.cancel')}</Button>
            </Dialog.Close>
            <Button variant="primary" disabled={busy} onClick={() => void run()}>
              {t('export.exportButton')}
            </Button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
};
