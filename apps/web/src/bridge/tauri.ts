import { parseProjectDocument, type ProjectDocument } from '@ovoproject/core';
import { invoke } from '@tauri-apps/api/core';
import { BridgeError, type BridgeCapabilities, type BridgeWriteFormat, type BridgeWriteResult, type ProjectBridge } from './types';

interface BridgeResponse {
  ok: boolean;
  error?: { code: string; message: string };
  [key: string]: unknown;
}

/** One request/response line through the Rust shell (apps/desktop/src-tauri/src/bridge.rs). */
const request = async <T extends BridgeResponse>(body: Record<string, unknown>): Promise<T> => {
  const raw = await invoke<string>('bridge_request', { body: JSON.stringify(body) });
  const res = JSON.parse(raw) as T;
  if (!res.ok) throw new BridgeError(res.error?.code ?? 'bridge', res.error?.message ?? 'bridge error');
  return res;
};

/**
 * Desktop bridge: the Rust shell keeps the Java `filebridge stdio` process alive and forwards
 * one JSON line per request.
 */
export class TauriProjectBridge implements ProjectBridge {
  readonly kind = 'tauri' as const;
  lastError: { code: string; message: string } | null = null;

  async available(): Promise<boolean> {
    try {
      const status = await invoke<{ available: boolean; error: { code: string; message: string } | null }>('bridge_status');
      this.lastError = status.error;
      return status.available;
    } catch (e) {
      this.lastError = { code: 'invoke', message: String(e) };
      return false;
    }
  }

  async capabilities(): Promise<BridgeCapabilities> {
    const res = await request<BridgeResponse & BridgeCapabilities>({ op: 'capabilities' });
    return { read: res.read, write: res.write, mpxj: res.mpxj };
  }

  async readPath(path: string): Promise<ProjectDocument> {
    const res = await request<BridgeResponse & { document: unknown }>({ op: 'read', path });
    return parseProjectDocument(res.document);
  }

  async readBytes(name: string, bytes: Uint8Array): Promise<ProjectDocument> {
    // Dropped files arrive as paths in Tauri; bytes only come from the browser picker.
    const path = await invoke<string>('write_temp_file', { name, bytes: Array.from(bytes) });
    return this.readPath(path);
  }

  async writePath(format: BridgeWriteFormat, path: string, document: ProjectDocument, sourcePath: string | null): Promise<BridgeWriteResult> {
    const res = await request<BridgeResponse & { bytes: number; backup: string | null }>({ op: 'write', format, path, document, sourcePath });
    return { bytes: res.bytes, backup: res.backup ?? null };
  }

  async exportContent(format: BridgeWriteFormat, document: ProjectDocument): Promise<Uint8Array> {
    const res = await request<BridgeResponse & { content: string }>({ op: 'export', format, document });
    return new TextEncoder().encode(res.content);
  }
}

/** @deprecated alias */
export const TauriProjectReader = TauriProjectBridge;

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
  /** Writes `contents`; an existing file is first copied to `<path>.bak`. Returns the backup path. */
  writeTextFile: (path: string, contents: string) => invoke<string | null>('write_text_file_with_backup', { path, contents }),
  /** Binary variant of `writeTextFile` (xlsx and other generated files). */
  writeBinaryFile: (path: string, bytes: Uint8Array) => invoke<string | null>('write_binary_file_with_backup', { path, bytes: Array.from(bytes) }),
  /** System print dialog of the WebView (PDF via "Save as PDF"). */
  print: () => invoke<void>('plugin:webview|print'),
};
