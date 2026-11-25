import { isTauri } from '@/lib/platform';
import { HttpProjectReader } from './http';
import { TauriProjectReader } from './tauri';
import type { ProjectReader } from './types';

let reader: ProjectReader | null = null;

export const projectReader = (): ProjectReader => {
  if (!reader) reader = isTauri() ? new TauriProjectReader() : new HttpProjectReader();
  return reader;
};

export * from './types';
