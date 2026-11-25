import { type Patch, applyPatches, enablePatches, produceWithPatches, setAutoFreeze } from 'immer';
import type { ProjectDocument } from '../model/document.js';
import { applySchedule, computeSchedule } from '../scheduler/schedule.js';
import { consumePendingReschedule } from './task-edits.js';

enablePatches();
// Deep-freezing a 5000-task document after every edit costs more than the edit itself;
// the document is treated as immutable by convention (edits go through `update`).
setAutoFreeze(false);

export interface HistoryEntry {
  label: string;
  patches: Patch[];
  inversePatches: Patch[];
  at: number;
}

export type SessionListener = (session: DocumentSession) => void;

/**
 * Holds the current document and an undo/redo history. Every change goes through
 * `update(label, recipe)`; Immer records the patches, so undo is generic and works for
 * any edit (rename, reschedule, paste of 500 rows) without per-command inverse code.
 * Framework-agnostic: the UI subscribes and re-reads `doc`.
 */
export class DocumentSession {
  private current: ProjectDocument;
  private undoStack: HistoryEntry[] = [];
  private redoStack: HistoryEntry[] = [];
  private listeners = new Set<SessionListener>();
  /** Whether the document differs from the last loaded/saved state. */
  dirty = false;

  constructor(
    doc: ProjectDocument,
    readonly maxHistory = 500,
  ) {
    this.current = doc;
  }

  get doc(): ProjectDocument {
    return this.current;
  }

  get canUndo(): boolean {
    return this.undoStack.length > 0;
  }

  get canRedo(): boolean {
    return this.redoStack.length > 0;
  }

  get undoLabel(): string | null {
    return this.undoStack.at(-1)?.label ?? null;
  }

  get redoLabel(): string | null {
    return this.redoStack.at(-1)?.label ?? null;
  }

  private batching: { label: string; patches: Patch[]; inverse: Patch[] } | null = null;

  /**
   * Run several `update` calls as one history entry (one undo step), e.g. a clipboard paste
   * that writes many cells through the ordinary cell editors.
   */
  batch<T>(label: string, fn: () => T): T {
    if (this.batching) return fn();
    this.batching = { label, patches: [], inverse: [] };
    try {
      return fn();
    } finally {
      const b = this.batching;
      this.batching = null;
      if (b && b.patches.length) {
        this.undoStack.push({
          label: b.label,
          patches: b.patches,
          inversePatches: b.inverse,
          at: Date.now(),
        });
        if (this.undoStack.length > this.maxHistory) this.undoStack.shift();
        this.redoStack = [];
        this.dirty = true;
        this.emit();
      }
    }
  }

  /** Apply a change. Returns false when the recipe changed nothing (no history entry). */
  update(label: string, recipe: (draft: ProjectDocument) => void): boolean {
    consumePendingReschedule();
    const [edited, patches, inversePatches] = produceWithPatches(this.current, recipe);
    let next = edited;
    let allPatches = patches;
    let allInverse = inversePatches;
    if (consumePendingReschedule() && patches.length > 0) {
      // Second, cheap pass on the plain edited document: only tasks whose dates change are touched.
      const result = computeSchedule(edited);
      const [scheduled, p2, i2] = produceWithPatches(
        edited,
        (d) => void applySchedule(d, result, edited),
      );
      next = scheduled;
      allPatches = [...patches, ...p2];
      allInverse = [...i2, ...inversePatches];
    }
    if (allPatches.length === 0) return false;
    this.current = next;
    if (this.batching) {
      this.batching.patches.push(...allPatches);
      this.batching.inverse.unshift(...allInverse);
      this.emit();
      return true;
    }
    this.undoStack.push({ label, patches: allPatches, inversePatches: allInverse, at: Date.now() });
    if (this.undoStack.length > this.maxHistory) this.undoStack.shift();
    this.redoStack = [];
    this.dirty = true;
    this.emit();
    return true;
  }

  undo(): boolean {
    const entry = this.undoStack.pop();
    if (!entry) return false;
    this.current = applyPatches(this.current, entry.inversePatches);
    this.redoStack.push(entry);
    this.dirty = true;
    this.emit();
    return true;
  }

  redo(): boolean {
    const entry = this.redoStack.pop();
    if (!entry) return false;
    this.current = applyPatches(this.current, entry.patches);
    this.undoStack.push(entry);
    this.dirty = true;
    this.emit();
    return true;
  }

  /** Replace the document (file opened / new project) and clear the history. */
  replace(doc: ProjectDocument): void {
    this.current = doc;
    this.undoStack = [];
    this.redoStack = [];
    this.dirty = false;
    this.emit();
  }

  markSaved(): void {
    this.dirty = false;
    this.emit();
  }

  subscribe(listener: SessionListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private emit(): void {
    for (const l of this.listeners) l(this);
  }
}
