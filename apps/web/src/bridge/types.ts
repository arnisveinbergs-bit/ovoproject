import type { ProjectDocument } from '@ovoproject/core';

/** How the UI reaches the Java file bridge (MPXJ). Implementations: HTTP (dev) and Tauri (desktop). */
export interface ProjectReader {
  readonly kind: 'http' | 'tauri';
  /** Cheap liveness check; false means Microsoft Project files cannot be opened right now. */
  available(): Promise<boolean>;
  /** Read a file on disk by path (desktop). */
  readPath(path: string): Promise<ProjectDocument>;
  /** Read a file from its bytes (browser file picker / drop). */
  readBytes(name: string, bytes: Uint8Array): Promise<ProjectDocument>;
}

export class BridgeError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'BridgeError';
  }
}
