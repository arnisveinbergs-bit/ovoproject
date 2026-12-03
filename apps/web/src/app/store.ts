import { DocumentSession, emptyProjectDocument, TableSettingsSchema, type BarKind, type BarStyle, type ProjectDocument, type TableSettings, type TaskBarOverride, type TaskFormat, type ViewKind, type ViewSettings } from '@ovoproject/core';
import { useSyncExternalStore } from 'react';

/** The one open document of this window and its undo history. */
export const session = new DocumentSession(emptyProjectDocument());

export type OvoTaskDialog = 'connect' | 'import' | 'export' | 'exportSelection' | 'csvImport';

export interface UiState {
  /** File shown in the title; null until something is opened. */
  fileName: string | null;
  /** Full path on desktop (null in the browser). */
  filePath: string | null;
  hasProject: boolean;
  busy: string | null;
  /** Focused row (keyboard cursor). */
  selectedUid: number | null;
  /** All selected rows (range/toggle selection); always contains selectedUid when not null. */
  selectedUids: number[];
  /** Anchor for shift-range selection. */
  anchorUid: number | null;
  bridgeAvailable: boolean | null;
  /** Why the bridge is unavailable, as the desktop shell reported it (null in the browser). */
  bridgeError: string | null;
  /** Gantt zoom level id and whether the chart pane is shown. */
  zoomId: string;
  showGantt: boolean;
  /** Width of the table pane in px (the Gantt takes the rest). */
  tableWidth: number;
  /** Ask the table to open an editor (after inserting a task). */
  editRequest: { uid: number; column: string } | null;
  /** Timestamp token: ask the Gantt to scroll to the selected task. */
  scrollToSelected: number;
  /** Zoom step asked for from outside the plan view (native menu): -1 out, 1 in, 0 fit. */
  zoomRequest: { direction: -1 | 1 | 0; at: number } | null;
  /** "Save as…" dialog visibility. */
  saveAsOpen: boolean;
  /** Open OvoTask dialog, if any. */
  ovotaskDialog: OvoTaskDialog | null;
  /** Output dialogs: print and export. */
  outputDialog: 'print' | 'excel' | 'csv' | null;
  /** Find bar above the table. */
  findOpen: boolean;
  /** Main view. */
  view: ViewKind;
  /** Table settings (columns, filter, sort, group) per view key. */
  tables: Record<string, TableSettings>;
  /** Collapsed group header keys. */
  collapsedGroups: ReadonlySet<string>;
  showCritical: boolean;
  showBaseline: boolean;
  showSlack: boolean;
  baselineIndex: number;
  timelineTasks: number[];
  barStyles: Partial<Record<BarKind, BarStyle>>;
  taskBars: Record<string, TaskBarOverride>;
  taskFormats: Record<string, TaskFormat>;
  /** Focused row of the resource sheet. */
  selectedResourceUid: number | null;
  /** Recently opened files (desktop only), newest first. */
  recent: { path: string; name: string; at: number }[];
  /** Pending "Save changes?" question, answered through `resolve`. */
  unsavedPrompt: { resolve: (answer: 'save' | 'discard' | 'cancel') => void } | null;
}

let ui: UiState = {
  fileName: null,
  filePath: null,
  hasProject: false,
  busy: null,
  selectedUid: null,
  selectedUids: [],
  anchorUid: null,
  bridgeAvailable: null,
  bridgeError: null,
  recent: [],
  unsavedPrompt: null,
  zoomId: 'months-weeks',
  showGantt: true,
  tableWidth: 620,
  editRequest: null,
  scrollToSelected: 0,
  zoomRequest: null,
  saveAsOpen: false,
  ovotaskDialog: null,
  outputDialog: null,
  findOpen: false,
  view: 'gantt',
  tables: {},
  collapsedGroups: new Set(),
  showCritical: true,
  showBaseline: false,
  showSlack: false,
  baselineIndex: 0,
  timelineTasks: [],
  barStyles: {},
  taskBars: {},
  taskFormats: {},
  selectedResourceUid: null,
};
const uiListeners = new Set<() => void>();

export const setUi = (patch: Partial<UiState>) => {
  ui = { ...ui, ...patch };
  for (const l of uiListeners) l();
};

const subscribeUi = (l: () => void) => {
  uiListeners.add(l);
  return () => uiListeners.delete(l);
};

export const useUi = (): UiState => useSyncExternalStore(subscribeUi, () => ui, () => ui);
export const getUi = (): UiState => ui;

const EMPTY_TABLE = TableSettingsSchema.parse({});

/** Table settings of a view (defaults when none were saved). */
export const tableOf = (view: string): TableSettings => ui.tables[view] ?? EMPTY_TABLE;

export const updateTable = (view: string, patch: Partial<TableSettings>) => setUi({ tables: { ...ui.tables, [view]: { ...tableOf(view), ...patch } } });

export const toggleGroup = (key: string) => {
  const next = new Set(ui.collapsedGroups);
  if (next.has(key)) next.delete(key);
  else next.add(key);
  setUi({ collapsedGroups: next });
};

/** View state to embed in a saved `.ovoproj`. */
export const viewSettingsFromUi = (): ViewSettings => ({
  current: ui.view,
  zoomId: ui.zoomId,
  tableWidth: ui.tableWidth,
  showCritical: ui.showCritical,
  showBaseline: ui.showBaseline,
  showSlack: ui.showSlack,
  baselineIndex: ui.baselineIndex,
  tables: ui.tables,
  timelineTasks: ui.timelineTasks,
  barStyles: ui.barStyles as Record<string, BarStyle>,
  taskBars: ui.taskBars,
  taskFormats: ui.taskFormats,
});

/** Restore view state from an opened document. */
export const applyViewSettings = (v: ViewSettings) =>
  setUi({ view: v.current, zoomId: v.zoomId, tableWidth: v.tableWidth, showCritical: v.showCritical, showBaseline: v.showBaseline, showSlack: v.showSlack, baselineIndex: v.baselineIndex, tables: v.tables, timelineTasks: v.timelineTasks, barStyles: v.barStyles as Partial<Record<BarKind, BarStyle>>, taskBars: v.taskBars, taskFormats: v.taskFormats, collapsedGroups: new Set() });

/** Select one row (plain click / keyboard move). */
export const selectOnly = (uid: number | null) => setUi({ selectedUid: uid, selectedUids: uid === null ? [] : [uid], anchorUid: uid });

/** Toggle a row in the selection (Ctrl/Cmd+click). */
export const selectToggle = (uid: number) => {
  const set = new Set(ui.selectedUids);
  if (set.has(uid)) set.delete(uid);
  else set.add(uid);
  setUi({ selectedUid: uid, selectedUids: [...set], anchorUid: uid });
};

/** Select the range between the anchor and `uid` in the given visible row order (Shift+click / Shift+arrows). */
export const selectRange = (uid: number, visibleUids: readonly number[]) => {
  const anchor = ui.anchorUid ?? ui.selectedUid ?? uid;
  const a = visibleUids.indexOf(anchor);
  const b = visibleUids.indexOf(uid);
  if (a < 0 || b < 0) return selectOnly(uid);
  const [lo, hi] = a < b ? [a, b] : [b, a];
  setUi({ selectedUid: uid, selectedUids: visibleUids.slice(lo, hi + 1), anchorUid: anchor });
};

// The session emits on every change; React re-renders from the new document reference.
let version = 0;
session.subscribe(() => {
  version++;
  for (const l of sessionListeners) l();
});
const sessionListeners = new Set<() => void>();
const subscribeSession = (l: () => void) => {
  sessionListeners.add(l);
  return () => sessionListeners.delete(l);
};

export interface SessionView {
  doc: ProjectDocument;
  canUndo: boolean;
  canRedo: boolean;
  undoLabel: string | null;
  redoLabel: string | null;
  dirty: boolean;
  version: number;
}

let cached: SessionView | null = null;
const snapshot = (): SessionView => {
  if (!cached || cached.version !== version) {
    cached = {
      doc: session.doc,
      canUndo: session.canUndo,
      canRedo: session.canRedo,
      undoLabel: session.undoLabel,
      redoLabel: session.redoLabel,
      dirty: session.dirty,
      version,
    };
  }
  return cached;
};

export const useSession = (): SessionView => useSyncExternalStore(subscribeSession, snapshot, snapshot);
