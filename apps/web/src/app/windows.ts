/**
 * One project per window (desktop), as in Microsoft Project: opening a file while this window
 * already shows a project asks the shell for another window, which opens the file itself.
 */
import { isTauri } from '@/lib/platform';
import { getUi, session } from './store';

/** Marker the shell hands a new window that should start with an empty plan. */
export const NEW_PROJECT = '<new>';

/** A file may replace this window's content when it shows nothing worth keeping. */
export const shouldOpenHere = (): boolean => {
  if (!isTauri()) return true;
  const ui = getUi();
  return !ui.hasProject || (ui.filePath === null && !session.dirty);
};

export const openInNewWindow = async (path: string | null): Promise<void> => {
  const { invoke } = await import('@tauri-apps/api/core');
  await invoke('open_new_window', { path });
};
