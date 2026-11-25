import type { ProjectDocument } from '../model/document.js';

/** File formats OvoProject can save. */
export type SaveFormat = 'ovoproj' | 'mspdi' | 'mpp';

export const SAVE_FORMAT_EXTENSION: Record<SaveFormat, string> = {
  ovoproj: 'ovoproj',
  mspdi: 'xml',
  mpp: 'mpp',
};

export const saveFormatForExtension = (ext: string): SaveFormat | null => {
  switch (ext.toLowerCase()) {
    case 'ovoproj':
      return 'ovoproj';
    case 'xml':
      return 'mspdi';
    case 'mpp':
    case 'mpt':
      return 'mpp';
    default:
      return null;
  }
};

export interface WriteResult {
  /** Where the file was written (desktop) or null when the content was handed back (browser). */
  path: string | null;
  bytes: number;
  /** Backup copy made before overwriting, if any. */
  backup: string | null;
}

export interface WriteRequest {
  document: ProjectDocument;
  /** Target path on disk; null asks for the content instead (browser download). */
  path: string | null;
  /** Original file the document was opened from (lets an .mpp writer keep views and formatting). */
  sourcePath: string | null;
  /** Writer options carried to the bridge inside the document (`document.export`). */
  options?: ExportOptions;
}

export interface ExportOptions {
  /** Leave every cost, rate and baseline cost out (Project Plan 365 for Mac compatibility). */
  omitCosts?: boolean;
}

/**
 * One writer per format. Availability is dynamic: MSPDI needs the file bridge, .mpp needs the
 * bridge plus a licensed Aspose adapter; the native format needs nothing.
 */
export interface ProjectFileWriter {
  readonly format: SaveFormat;
  /** Whether this writer can work right now, with a machine-readable reason when not. */
  availability(): Promise<{ available: boolean; reason: string | null }>;
  /** Write to `path`, or return the serialized content when `path` is null. */
  write(request: WriteRequest): Promise<WriteResult & { content?: Uint8Array | string }>;
}

export class WriterRegistry {
  private readonly writers = new Map<SaveFormat, ProjectFileWriter>();

  register(writer: ProjectFileWriter): this {
    this.writers.set(writer.format, writer);
    return this;
  }

  get(format: SaveFormat): ProjectFileWriter | undefined {
    return this.writers.get(format);
  }

  formats(): SaveFormat[] {
    return [...this.writers.keys()];
  }
}

/** The native format: the whole document as JSON, lossless (includes view state). */
export const serializeNative = (document: ProjectDocument, path: string | null): string =>
  JSON.stringify({ ...document, source: { format: 'ovoproj', path } });
