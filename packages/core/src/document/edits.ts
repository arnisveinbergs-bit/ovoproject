import type { ProjectDocument } from '../model/document.js';

/**
 * Edit recipes: pure functions on a draft document, used with `DocumentSession.update`.
 * Phase 1 holds the basic ones; the scheduler-aware edits arrive in Phase 2.
 */

const findTask = (doc: ProjectDocument, uid: number) => {
  const t = doc.tasks.find((x) => x.uid === uid);
  if (!t) throw new Error(`task ${uid} not found`);
  return t;
};

export const renameTask = (uid: number, name: string) => (doc: ProjectDocument) => {
  const t = findTask(doc, uid);
  t.name = name;
  if (name.trim() !== '') t.blank = false;
};

export const setTaskNotes = (uid: number, notes: string | null) => (doc: ProjectDocument) => {
  findTask(doc, uid).notes = notes && notes !== '' ? notes : null;
};

export const setTaskExpanded = (uid: number, expanded: boolean) => (doc: ProjectDocument) => {
  findTask(doc, uid).expanded = expanded;
};

/** Expand or collapse every summary task at once (outline level 0 is the project summary). */
export const setAllExpanded = (expanded: boolean) => (doc: ProjectDocument) => {
  for (const t of doc.tasks) if (t.summary && t.outlineLevel > 0) t.expanded = expanded;
};

/** Show only the first `level` outline levels (MS Project "Outline level N"). */
export const expandToLevel = (level: number) => (doc: ProjectDocument) => {
  for (const t of doc.tasks) if (t.summary) t.expanded = t.outlineLevel < level;
};

export const setTaskPercentComplete = (uid: number, percent: number) => (doc: ProjectDocument) => {
  findTask(doc, uid).percentComplete = Math.max(0, Math.min(100, Math.round(percent)));
};

export const setTaskActive = (uid: number, active: boolean) => (doc: ProjectDocument) => {
  findTask(doc, uid).active = active;
};

export const setProjectTitle = (title: string | null) => (doc: ProjectDocument) => {
  doc.project.title = title;
};
