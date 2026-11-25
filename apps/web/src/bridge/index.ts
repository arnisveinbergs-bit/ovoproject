import { isTauri } from '@/lib/platform';
import { HttpProjectBridge } from './http';
import { TauriProjectBridge } from './tauri';
import type { ProjectBridge } from './types';

let bridge: ProjectBridge | null = null;

export const projectBridge = (): ProjectBridge => {
  if (!bridge) bridge = isTauri() ? new TauriProjectBridge() : new HttpProjectBridge();
  return bridge;
};

/** @deprecated alias */
export const projectReader = projectBridge;

export * from './types';
