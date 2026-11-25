import { parseProjectDocument, type ProjectDocument } from '@ovoproject/core';
import { BridgeError, type BridgeCapabilities, type BridgeWriteFormat, type BridgeWriteResult, type ProjectBridge } from './types';

const DEFAULT_URL = 'http://127.0.0.1:4711';

interface Envelope {
  ok?: boolean;
  error?: { code: string; message: string };
  document?: unknown;
}

const unwrap = async <T>(res: Response): Promise<T> => {
  const json = (await res.json()) as Envelope & T;
  if (!res.ok || json.error || json.ok === false) {
    throw new BridgeError(json.error?.code ?? `http_${res.status}`, json.error?.message ?? res.statusText);
  }
  return json;
};

const toDocument = async (res: Response): Promise<ProjectDocument> => {
  const json = await unwrap<Envelope>(res);
  return parseProjectDocument(json.document ?? json);
};

/** Development bridge: `pnpm dev:bridge` runs `filebridge serve` on localhost. */
export class HttpProjectBridge implements ProjectBridge {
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

  async capabilities(): Promise<BridgeCapabilities> {
    return unwrap<BridgeCapabilities>(await fetch(`${this.baseUrl}/capabilities`));
  }

  async readPath(path: string): Promise<ProjectDocument> {
    const res = await fetch(`${this.baseUrl}/read`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ path }) });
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

  async writePath(format: BridgeWriteFormat, path: string, document: ProjectDocument, sourcePath: string | null): Promise<BridgeWriteResult> {
    const res = await fetch(`${this.baseUrl}/write`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ op: 'write', format, path, document, sourcePath }),
    });
    const json = await unwrap<{ bytes: number; backup: string | null }>(res);
    return { bytes: json.bytes, backup: json.backup ?? null };
  }

  async exportContent(format: BridgeWriteFormat, document: ProjectDocument): Promise<Uint8Array> {
    const res = await fetch(`${this.baseUrl}/export?format=${encodeURIComponent(format)}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(document),
    });
    if (!res.ok) {
      const text = await res.text();
      try {
        const json = JSON.parse(text) as Envelope;
        throw new BridgeError(json.error?.code ?? `http_${res.status}`, json.error?.message ?? res.statusText);
      } catch (e) {
        if (e instanceof BridgeError) throw e;
        throw new BridgeError(`http_${res.status}`, text || res.statusText);
      }
    }
    return new Uint8Array(await res.arrayBuffer());
  }
}

/** @deprecated alias */
export const HttpProjectReader = HttpProjectBridge;
