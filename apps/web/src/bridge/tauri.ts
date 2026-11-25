import { parseProjectDocument, type ProjectDocument } from '@ovoproject/core';
import { invoke } from '@tauri-apps/api/core';
import { BridgeError, type ProjectReader } from './types';

interface BridgeResponse {
  ok: boolean;
  document?: unknown;
  error?: { code: string; message: string };
}

/**
 * Desktop bridge: the Rust shell keeps the Java `filebridge stdio` process alive and forwards
 * one JSON line per request (see apps/desktop/src-tauri/src/bridge.rs).
 */
export class TauriProjectReader implements ProjectReader {
  readonly kind = 'tauri' as const;

  async available(): Promise<boolean> {
    try {
      return await invoke<boolean>('bridge_available');
    } catch {
      return false;
    }
  }

  async readPath(path: string): Promise<ProjectDocument> {
    const raw = await invoke<string>('bridge_read', { path });
    const res = JSON.parse(raw) as BridgeResponse;
    if (!res.ok) throw new BridgeError(res.error?.code ?? 'bridge', res.error?.message ?? 'bridge error');
    return parseProjectDocument(res.document);
  }

  async readBytes(name: string, bytes: Uint8Array): Promise<ProjectDocument> {
    // Dropped files arrive as paths in Tauri; bytes only come from the browser picker.
    const path = await invoke<string>('write_temp_file', { name, bytes: Array.from(bytes) });
    return this.readPath(path);
  }
}

/** Native file dialogs and text file IO, available only inside the shell. */
export const desktop = {
  async pickOpenPath(filters: { name: string; extensions: string[] }[]): Promise<string | null> {
    const { open } = await import('@tauri-apps/plugin-dialog');
    const picked = await open({ multiple: false, directory: false, filters });
    return typeof picked === 'string' ? picked : null;
  },
  async pickSavePath(defaultPath: string, filters: { name: string; extensions: string[] }[]): Promise<string | null> {
    const { save } = await import('@tauri-apps/plugin-dialog');
    return (await save({ defaultPath, filters })) ?? null;
  },
  readTextFile: (path: string) => invoke<string>('read_text_file', { path }),
  /** Writes `contents`; an existing file is first copied to `<path>.bak`. */
  writeTextFile: (path: string, contents: string) => invoke<void>('write_text_file_with_backup', { path, contents }),
};
