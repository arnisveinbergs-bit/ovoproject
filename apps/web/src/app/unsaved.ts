/**
 * "Save changes?" before the document is replaced (new project, open), the window closes or
 * the app quits. The question is an in-app dialog (UnsavedDialog) so it works the same on the
 * desktop and in the browser; "Save" writes the current file (or asks for a path) first.
 */
import { isTauri } from '@/lib/platform';
import { currentSaveFormat, saveDocument } from './save';
import { getUi, session, setUi } from './store';

export type UnsavedAnswer = 'save' | 'discard' | 'cancel';

const ask = (): Promise<UnsavedAnswer> =>
  new Promise((resolve) => {
    setUi({ unsavedPrompt: { resolve } });
  });

/** Saves to the current file when it is writable in place; otherwise asks for a path. */
const saveNow = async (): Promise<boolean> => {
  const ui = getUi();
  const format = currentSaveFormat();
  if (format && ui.filePath && isTauri()) return saveDocument(format, ui.filePath);
  return saveDocument(format ?? 'ovoproj', null);
};

/**
 * True when the caller may go on: nothing to lose, the user saved, or chose to discard.
 * False when the user cancelled (or saving failed).
 */
export const ensureSaved = async (): Promise<boolean> => {
  if (!getUi().hasProject || !session.dirty) return true;
  if (getUi().unsavedPrompt) return false; // a question is already on screen
  const answer = await ask();
  setUi({ unsavedPrompt: null });
  if (answer === 'cancel') return false;
  if (answer === 'discard') return true;
  return saveNow();
};

/** Window close (desktop): asks, then destroys the window. */
export const requestCloseWindow = async () => {
  if (!(await ensureSaved())) return;
  const { invoke } = await import('@tauri-apps/api/core');
  await invoke('close_window');
};

/**
 * Quit (desktop menu item): asks here, then hands over to the shell, which asks the other
 * dirty windows one by one (`quit-requested`) and exits when none is left.
 */
export const requestQuit = async () => {
  const { invoke } = await import('@tauri-apps/api/core');
  if (!(await ensureSaved())) {
    await invoke('cancel_quit');
    return;
  }
  await invoke('quit_app');
};
