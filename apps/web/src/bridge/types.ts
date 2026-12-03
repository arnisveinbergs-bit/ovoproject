import type { ProjectDocument } from '@ovoproject/core';

export type BridgeWriteFormat = 'mspdi' | 'mpp';

export interface BridgeCapabilities {
  read: string[];
  write: { mspdi: boolean; mpp: boolean; mppReason?: string };
  mpxj: string;
}

export interface BridgeWriteResult {
  bytes: number;
  backup: string | null;
}

/**
 * How the UI reaches the Java file bridge (MPXJ). Implementations: HTTP (browser development)
 * and Tauri (desktop, one JSON line per request over the child process' stdio).
 */
export interface ProjectBridge {
  readonly kind: 'http' | 'tauri';
  /** Cheap liveness check; false means Microsoft Project files cannot be opened or saved right now. */
  available(): Promise<boolean>;
  /** Why the last `available()` returned false, when the bridge said (desktop only). */
  readonly lastError?: { code: string; message: string } | null;
  capabilities(): Promise<BridgeCapabilities>;
  /** Read a file on disk by path (desktop). */
  readPath(path: string): Promise<ProjectDocument>;
  /** Read a file from its bytes (browser file picker / drop). */
  readBytes(name: string, bytes: Uint8Array): Promise<ProjectDocument>;
  /** Write a file on disk (desktop); the bridge makes the `.bak` copy and writes atomically. */
  writePath(format: BridgeWriteFormat, path: string, document: ProjectDocument, sourcePath: string | null): Promise<BridgeWriteResult>;
  /** Serialize without touching the disk (browser download). */
  exportContent(format: BridgeWriteFormat, document: ProjectDocument): Promise<Uint8Array>;
}

/** @deprecated name kept for the Phase 1 code paths. */
export type ProjectReader = ProjectBridge;

export class BridgeError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'BridgeError';
  }
}
