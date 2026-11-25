import { DocumentSession, emptyProjectDocument, type ProjectDocument } from '@ovoproject/core';
import { useSyncExternalStore } from 'react';

/** The one open document of this window and its undo history. */
export const session = new DocumentSession(emptyProjectDocument());

export interface UiState {
  /** File shown in the title; null until something is opened. */
  fileName: string | null;
  /** Full path on desktop (null in the browser). */
  filePath: string | null;
  hasProject: boolean;
  busy: string | null;
  selectedUid: number | null;
  bridgeAvailable: boolean | null;
}

let ui: UiState = {
  fileName: null,
  filePath: null,
  hasProject: false,
  busy: null,
  selectedUid: null,
  bridgeAvailable: null,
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
