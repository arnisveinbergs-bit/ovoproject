import { parseProjectDocument, type ProjectDocument } from '@ovoproject/core';
import { BridgeError, type ProjectReader } from './types';

const DEFAULT_URL = 'http://127.0.0.1:4711';

const toDocument = async (res: Response): Promise<ProjectDocument> => {
  const json = (await res.json()) as { error?: { code: string; message: string } };
  if (!res.ok || json.error) {
    throw new BridgeError(json.error?.code ?? `http_${res.status}`, json.error?.message ?? res.statusText);
  }
  return parseProjectDocument(json);
};

/** Development bridge: `pnpm dev:bridge` runs `filebridge serve` on localhost. */
export class HttpProjectReader implements ProjectReader {
  readonly kind = 'http' as const;
  constructor(private readonly baseUrl: string = import.meta.env.VITE_BRIDGE_URL ?? DEFAULT_URL) {}

  async available(): Promise<boolean> {
    try {
      const res = await fetch(`${this.baseUrl}/health`, { signal: AbortSignal.timeout(1500) });
      return res.ok;
    } catch {
      return false;
    }
  }

  async readPath(path: string): Promise<ProjectDocument> {
    const res = await fetch(`${this.baseUrl}/read`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ path }),
    });
    return toDocument(res);
  }

  async readBytes(name: string, bytes: Uint8Array): Promise<ProjectDocument> {
    const res = await fetch(`${this.baseUrl}/read-bytes?name=${encodeURIComponent(name)}`, {
      method: 'POST',
      headers: { 'content-type': 'application/octet-stream' },
      body: bytes as BodyInit,
    });
    return toDocument(res);
  }
}
