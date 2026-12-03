/**
 * Recently opened files of the desktop app (paths only, so browser mode has none). Kept in
 * localStorage, newest first, de-duplicated by path; the native "Open recent" submenu and the
 * start page read it from the UI state.
 */
import { baseName, isTauri } from '@/lib/platform';
import { getUi, setUi } from './store';

export interface RecentFile {
  path: string;
  name: string;
  /** Epoch ms of the last open. */
  at: number;
}

const KEY = 'ovoproject.recent';
export const MAX_RECENT = 10;

const read = (): RecentFile[] => {
  try {
    const raw = localStorage.getItem(KEY);
    const list = raw ? (JSON.parse(raw) as unknown) : [];
    return Array.isArray(list)
      ? list
          .filter((x): x is RecentFile => !!x && typeof x.path === 'string')
          .map((x) => ({ ...x, name: baseName(x.path) }))
      : [];
  } catch {
    return [];
  }
};

const write = (list: RecentFile[]) => {
  try {
    localStorage.setItem(KEY, JSON.stringify(list));
  } catch {
    /* storage unavailable: the list just does not persist */
  }
  setUi({ recent: list });
};

/** Loads the list into the UI state at start-up. */
export const loadRecent = () => {
  if (isTauri()) setUi({ recent: read() });
};

export const addRecent = (path: string) => {
  if (!isTauri()) return;
  const rest = getUi().recent.filter((x) => x.path !== path);
  write([{ path, name: baseName(path), at: Date.now() }, ...rest].slice(0, MAX_RECENT));
};

export const removeRecent = (path: string) => write(getUi().recent.filter((x) => x.path !== path));

export const clearRecent = () => write([]);

/** The folder part of a path, for disambiguating equal file names in the menu. */
export const parentDir = (path: string): string => path.replace(/[\\/][^\\/]*$/, '');
