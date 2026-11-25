import { normalizeAndSchedule, parseProjectDocument, type ProjectDocument } from '@ovoproject/core';
import { BRIDGE_EXTENSIONS, NATIVE_EXTENSION } from '@ovoproject/shared';
import { toast } from 'sonner';
import { desktop } from '@/bridge/tauri';
import { projectReader } from '@/bridge';
import { i18next } from '@/lib/i18n';
import { baseName, fileExtension, isTauri, readFileBytes, readFileText } from '@/lib/platform';
import { session, setUi } from './store';

const t = (key: string, opts?: Record<string, unknown>) => i18next.t(key, opts);

export const OPEN_FILTERS = [
  { name: 'Project files', extensions: ['mpp', 'mpt', 'xml', 'mpx', NATIVE_EXTENSION] },
  { name: 'Microsoft Project', extensions: ['mpp', 'mpt'] },
  { name: 'Project XML', extensions: ['xml'] },
  { name: 'MPX', extensions: ['mpx'] },
  { name: 'OvoProject', extensions: [NATIVE_EXTENSION] },
];
export const SAVE_FILTERS = [{ name: 'OvoProject', extensions: [NATIVE_EXTENSION] }];

const isBridgeExtension = (ext: string) => (BRIDGE_EXTENSIONS as readonly string[]).includes(ext);

const announceOpened = (name: string, doc: ProjectDocument) => {
  const tasks = doc.tasks.filter((x) => !x.blank && x.outlineLevel > 0).length;
  toast.success(t('file.opened', { name, tasks, relations: doc.relations.length, resources: doc.resources.length }));
  if (doc.source.format !== 'ovoproj' && doc.source.format !== 'new') {
    toast.message(t('file.readOnlySource', { format: doc.source.format.toUpperCase() }), { duration: 7000 });
  }
};

/** Dates of auto tasks before/after our recalculation, to tell the user what moved. */
const countDateChanges = (before: ProjectDocument, after: ProjectDocument): number => {
  const prev = new Map(before.tasks.map((t) => [t.uid, `${t.start}|${t.finish}`]));
  let n = 0;
  for (const t of after.tasks) if (!t.blank && t.outlineLevel > 0 && prev.get(t.uid) !== `${t.start}|${t.finish}`) n++;
  return n;
};

const install = (doc: ProjectDocument, name: string, path: string | null) => {
  // Like MS Project with automatic calculation on: the plan is recalculated when opened.
  const scheduled = structuredClone(doc);
  normalizeAndSchedule(scheduled);
  const moved = countDateChanges(doc, scheduled);
  session.replace(scheduled);
  const first = scheduled.tasks.find((x) => x.outlineLevel > 0 && !x.blank)?.uid ?? null;
  setUi({ fileName: name, filePath: path, hasProject: true, selectedUid: first, selectedUids: first === null ? [] : [first], anchorUid: first });
  announceOpened(name, scheduled);
  if (moved > 0) toast.message(t('msg.rescheduled', { count: moved }), { duration: 6000 });
};

const fail = (name: string, err: unknown) => {
  console.error(err);
  const message = err instanceof Error ? err.message : String(err);
  toast.error(t('file.openFailed', { name }), { description: message });
};

/** Browser (and dropped `File` objects anywhere): read the bytes and hand them to the bridge. */
export const openFileObject = async (file: File) => {
  const name = file.name;
  const ext = fileExtension(name);
  setUi({ busy: t('file.opening', { name }) });
  try {
    if (ext === NATIVE_EXTENSION) {
      install(parseProjectDocument(JSON.parse(await readFileText(file))), name, null);
      return;
    }
    if (!isBridgeExtension(ext)) throw new Error(t('file.supported'));
    const reader = projectReader();
    if (!(await reader.available())) {
      toast.error(t('file.bridgeUnavailable'), { description: reader.kind === 'http' ? t('file.bridgeDevHint') : undefined });
      return;
    }
    const doc = await reader.readBytes(name, await readFileBytes(file));
    install(doc, name, null);
  } catch (err) {
    fail(name, err);
  } finally {
    setUi({ busy: null });
  }
};

/** Desktop: open by path (dialog result or a dropped path). */
export const openPath = async (path: string) => {
  const name = baseName(path);
  const ext = fileExtension(name);
  setUi({ busy: t('file.opening', { name }) });
  try {
    if (ext === NATIVE_EXTENSION) {
      const doc = parseProjectDocument(JSON.parse(await desktop.readTextFile(path)));
      doc.source = { format: 'ovoproj', path };
      install(doc, name, path);
      return;
    }
    if (!isBridgeExtension(ext)) throw new Error(t('file.supported'));
    const reader = projectReader();
    if (!(await reader.available())) {
      toast.error(t('file.bridgeUnavailable'));
      return;
    }
    install(await reader.readPath(path), name, path);
  } catch (err) {
    fail(name, err);
  } finally {
    setUi({ busy: null });
  }
};

/** "Open…": native dialog on desktop, `<input type=file>` in the browser. */
export const openWithDialog = async () => {
  if (isTauri()) {
    const path = await desktop.pickOpenPath(OPEN_FILTERS);
    if (path) await openPath(path);
    return;
  }
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = OPEN_FILTERS[0]!.extensions.map((e) => `.${e}`).join(',');
  input.onchange = () => {
    const file = input.files?.[0];
    if (file) void openFileObject(file);
  };
  input.click();
};

const nativeName = (fileName: string | null, doc: ProjectDocument) => {
  const base = (fileName ?? doc.project.title ?? doc.project.name ?? 'project').replace(/\.[^.]+$/, '');
  return `${base}.${NATIVE_EXTENSION}`;
};

/** Save in the native `.ovoproj` format (JSON). Project XML / .mpp writing arrives in Phase 3. */
export const saveAs = async (fileName: string | null, currentPath: string | null) => {
  const doc = session.doc;
  const suggested = nativeName(fileName, doc);
  if (isTauri()) {
    const target =
      currentPath && fileExtension(currentPath) === NATIVE_EXTENSION ? currentPath : await desktop.pickSavePath(suggested, SAVE_FILTERS);
    if (!target) return;
    const toWrite: ProjectDocument = { ...doc, source: { format: 'ovoproj', path: target } };
    await desktop.writeTextFile(target, JSON.stringify(toWrite));
    session.markSaved();
    setUi({ fileName: baseName(target), filePath: target });
    toast.success(t('file.saved', { name: baseName(target) }));
    return;
  }
  const blob = new Blob([JSON.stringify({ ...doc, source: { format: 'ovoproj', path: null } })], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = suggested;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
  session.markSaved();
  setUi({ fileName: suggested });
  toast.success(t('file.saved', { name: suggested }));
};

/**
 * Development only: `?open=/absolute/path.mpp` in the browser asks the HTTP bridge to read a
 * file by path, which the browser itself cannot do.
 */
export const openDevPathFromUrl = async () => {
  if (!import.meta.env.DEV || isTauri()) return;
  const path = new URLSearchParams(window.location.search).get('open');
  if (!path) return;
  const name = baseName(path);
  setUi({ busy: t('file.opening', { name }) });
  try {
    if (fileExtension(name) === NATIVE_EXTENSION) {
      // Vite serves files under the project root at /@fs/<absolute path> in development.
      const res = await fetch(`/@fs${path}`);
      if (!res.ok) throw new Error(`${res.status} ${res.statusText}`);
      install(parseProjectDocument(await res.json()), name, path);
      return;
    }
    const reader = projectReader();
    if (!(await reader.available())) {
      toast.error(t('file.bridgeUnavailable'), { description: t('file.bridgeDevHint') });
      return;
    }
    install(await reader.readPath(path), name, path);
  } catch (err) {
    fail(name, err);
  } finally {
    setUi({ busy: null });
  }
};

export const newProject = () => {
  const doc = parseProjectDocument({
    tasks: [
      { uid: 0, id: 0, name: '', outlineLevel: 0, summary: true },
      { uid: 1, id: 1, name: '', outlineLevel: 1, parentUid: 0, blank: true },
    ],
    calendars: [
      {
        uid: 1,
        name: 'Standard',
        days: [
          ...Array.from({ length: 5 }, () => ({ type: 'working', hours: [{ from: '08:00', to: '12:00' }, { from: '13:00', to: '17:00' }] })),
          { type: 'nonWorking', hours: [] },
          { type: 'nonWorking', hours: [] },
        ],
      },
    ],
    project: { defaultCalendarUid: 1 },
  });
  normalizeAndSchedule(doc);
  session.replace(doc);
  setUi({ fileName: null, filePath: null, hasProject: true, selectedUid: null, selectedUids: [], anchorUid: null });
};

export const refreshBridgeState = async () => {
  setUi({ bridgeAvailable: await projectReader().available() });
};
