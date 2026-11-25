import type { ProjectDocument } from '../model/document.js';
import { emptyCustomValues } from '../model/custom.js';
import type { Task } from '../model/task.js';

/**
 * Structural operations on the task list: row numbering, outline levels, WBS, insert,
 * delete, indent, outdent and move. They keep the invariant that `doc.tasks` is in
 * depth-first row order with every parent before its children.
 */

/** Recompute ids, outline levels, numbers, WBS and summary flags from the parent chain. */
export const renumber = (doc: ProjectDocument): void => {
  const byUid = new Map<number, Task>();
  for (const t of doc.tasks) byUid.set(t.uid, t);
  const childCounter = new Map<number | null, number>();
  const hasChildren = new Set<number>();
  for (const t of doc.tasks) if (t.parentUid !== null && !t.blank) hasChildren.add(t.parentUid);
  let id = 0;
  for (const t of doc.tasks) {
    t.id = id++;
    if (t.outlineLevel === 0) {
      t.outlineNumber = null;
      continue;
    }
    const parent = t.parentUid !== null ? byUid.get(t.parentUid) : undefined;
    const parentLevel = parent ? parent.outlineLevel : 0;
    t.outlineLevel = parentLevel + 1;
    if (t.blank) continue;
    const key = parent && parent.outlineLevel > 0 ? parent.uid : null;
    const n = (childCounter.get(key) ?? 0) + 1;
    childCounter.set(key, n);
    const number = parent && parent.outlineLevel > 0 && parent.outlineNumber ? `${parent.outlineNumber}.${n}` : String(n);
    const wasDefaultWbs = t.wbs === null || t.wbs === t.outlineNumber;
    t.outlineNumber = number;
    if (wasDefaultWbs) t.wbs = number;
    const summary = hasChildren.has(t.uid);
    if (summary !== t.summary) {
      t.summary = summary;
      if (summary) t.milestone = false;
    }
  }
};

/**
 * Links between a task and its own ancestors or descendants are impossible after an outline
 * change (MS Project deletes them too). Returns how many were removed.
 */
export const dropAncestorLinks = (doc: ProjectDocument): number => {
  const parentOf = new Map<number, number | null>();
  for (const t of doc.tasks) parentOf.set(t.uid, t.parentUid);
  const isAncestor = (a: number, b: number) => {
    for (let p = parentOf.get(b) ?? null; p !== null; p = parentOf.get(p) ?? null) if (p === a) return true;
    return false;
  };
  const before = doc.relations.length;
  doc.relations = doc.relations.filter((r) => !isAncestor(r.predecessorUid, r.successorUid) && !isAncestor(r.successorUid, r.predecessorUid));
  return before - doc.relations.length;
};

export const nextUid = (doc: ProjectDocument): number => doc.tasks.reduce((m, t) => Math.max(m, t.uid), 0) + 1;

/** Index of a task's last descendant (inclusive) in row order. */
export const subtreeEnd = (doc: ProjectDocument, index: number): number => {
  const level = doc.tasks[index]!.outlineLevel;
  let end = index;
  for (let i = index + 1; i < doc.tasks.length; i++) {
    const t = doc.tasks[i]!;
    if (t.outlineLevel <= level && !t.blank) break;
    // Blank rows directly under a summary belong to it; trailing blanks at the end stay out.
    if (t.blank && t.outlineLevel <= level) break;
    end = i;
  }
  return end;
};

const indexOfUid = (doc: ProjectDocument, uid: number): number => {
  const i = doc.tasks.findIndex((t) => t.uid === uid);
  if (i < 0) throw new Error(`task ${uid} not found`);
  return i;
};

export interface NewTaskOptions {
  name?: string;
  durationMinutes?: number | null;
  milestone?: boolean;
  blank?: boolean;
}

/** Build a task record with project defaults. */
export const makeTask = (doc: ProjectDocument, uid: number, parentUid: number | null, outlineLevel: number, o: NewTaskOptions = {}): Task => {
  const p = doc.project;
  const minutes = o.durationMinutes === undefined ? p.minutesPerDay : (o.durationMinutes ?? 0);
  return {
    uid,
    id: 0,
    guid: null,
    name: o.name ?? '',
    blank: o.blank ?? false,
    outlineLevel,
    outlineNumber: null,
    wbs: null,
    parentUid,
    summary: false,
    expanded: true,
    milestone: o.milestone ?? false,
    active: true,
    mode: p.newTasksAreManual ? 'manual' : 'auto',
    type: p.defaultTaskType,
    effortDriven: p.newTasksEffortDriven,
    estimated: o.blank ? false : p.newTasksEstimated && o.durationMinutes === undefined,
    recurring: false,
    duration: o.blank ? null : { minutes: o.milestone ? 0 : minutes, unit: p.defaultDurationUnit },
    start: null,
    finish: null,
    earlyStart: null,
    earlyFinish: null,
    lateStart: null,
    lateFinish: null,
    startSlack: null,
    finishSlack: null,
    totalSlack: null,
    freeSlack: null,
    critical: false,
    overallocated: false,
    constraintType: 'asSoonAsPossible',
    constraintDate: null,
    deadline: null,
    calendarUid: null,
    percentComplete: 0,
    percentWorkComplete: 0,
    actualStart: null,
    actualFinish: null,
    actualDuration: null,
    remainingDuration: null,
    stop: null,
    resume: null,
    work: null,
    actualWork: null,
    remainingWork: null,
    cost: null,
    actualCost: null,
    remainingCost: null,
    fixedCost: null,
    fixedCostAccrual: 'prorated',
    priority: 500,
    notes: null,
    hyperlink: null,
    createdAt: null,
    baselines: {},
    custom: emptyCustomValues(),
  };
};

/**
 * Insert a new task as a sibling before the task at `beforeUid` (MS Project "Insert task"
 * puts the new row above the selected one). With `beforeUid` null the task is appended at
 * the end of the top level. Returns the new uid.
 */
export const insertTaskBefore = (doc: ProjectDocument, beforeUid: number | null, o: NewTaskOptions = {}): number => {
  const uid = nextUid(doc);
  if (beforeUid === null) {
    const root = doc.tasks.find((t) => t.outlineLevel === 0);
    doc.tasks.push(makeTask(doc, uid, root ? root.uid : null, 1, o));
  } else {
    const i = indexOfUid(doc, beforeUid);
    const ref = doc.tasks[i]!;
    doc.tasks.splice(i, 0, makeTask(doc, uid, ref.parentUid, ref.outlineLevel, o));
  }
  renumber(doc);
  return uid;
};

/** Insert after the whole subtree of `afterUid` as its sibling (used by "new task below"). */
export const insertTaskAfter = (doc: ProjectDocument, afterUid: number, o: NewTaskOptions = {}): number => {
  const uid = nextUid(doc);
  const i = indexOfUid(doc, afterUid);
  const ref = doc.tasks[i]!;
  const end = subtreeEnd(doc, i);
  doc.tasks.splice(end + 1, 0, makeTask(doc, uid, ref.parentUid, ref.outlineLevel, o));
  renumber(doc);
  return uid;
};

/** Delete tasks with their descendants, and every link or assignment that touches them. */
export const deleteTasks = (doc: ProjectDocument, uids: readonly number[]): void => {
  const remove = new Set<number>();
  for (const uid of uids) {
    const i = doc.tasks.findIndex((t) => t.uid === uid);
    if (i < 0 || doc.tasks[i]!.outlineLevel === 0) continue;
    const end = subtreeEnd(doc, i);
    for (let k = i; k <= end; k++) remove.add(doc.tasks[k]!.uid);
  }
  if (remove.size === 0) return;
  doc.tasks = doc.tasks.filter((t) => !remove.has(t.uid));
  doc.relations = doc.relations.filter((r) => !remove.has(r.predecessorUid) && !remove.has(r.successorUid));
  doc.assignments = doc.assignments.filter((a) => !remove.has(a.taskUid));
  renumber(doc);
};

/** Previous sibling (same parent) above the task, if any. */
const previousSibling = (doc: ProjectDocument, index: number): Task | null => {
  const t = doc.tasks[index]!;
  for (let i = index - 1; i >= 0; i--) {
    const c = doc.tasks[i]!;
    if (c.blank) continue;
    if (c.outlineLevel < t.outlineLevel) return null;
    if (c.outlineLevel === t.outlineLevel) return c;
  }
  return null;
};

/** Make the task (and its subtree) a child of the previous sibling. Returns false when impossible. */
export const indentTask = (doc: ProjectDocument, uid: number): boolean => {
  const i = indexOfUid(doc, uid);
  const t = doc.tasks[i]!;
  if (t.outlineLevel === 0) return false;
  const prev = previousSibling(doc, i);
  if (!prev) return false;
  const end = subtreeEnd(doc, i);
  t.parentUid = prev.uid;
  for (let k = i; k <= end; k++) doc.tasks[k]!.outlineLevel++;
  prev.expanded = true;
  renumber(doc);
  dropAncestorLinks(doc);
  return true;
};

/**
 * Move the task one level up: it becomes the sibling following its former parent and, as in
 * MS Project, the siblings that followed it become its children.
 */
export const outdentTask = (doc: ProjectDocument, uid: number): boolean => {
  const i = indexOfUid(doc, uid);
  const t = doc.tasks[i]!;
  if (t.outlineLevel <= 1 || t.parentUid === null) return false;
  const parentIndex = doc.tasks.findIndex((x) => x.uid === t.parentUid);
  const parent = doc.tasks[parentIndex]!;
  const parentEnd = subtreeEnd(doc, parentIndex);
  const end = subtreeEnd(doc, i);
  // Following siblings (and their subtrees) become children of t.
  for (let k = end + 1; k <= parentEnd; k++) {
    const s = doc.tasks[k]!;
    if (s.parentUid === parent.uid) s.parentUid = t.uid;
  }
  for (let k = i; k <= parentEnd; k++) {
    const s = doc.tasks[k]!;
    if (k <= end) s.outlineLevel--;
  }
  t.parentUid = parent.parentUid;
  renumber(doc);
  dropAncestorLinks(doc);
  return true;
};

/** Swap the task's subtree with the previous (-1) or next (+1) sibling subtree. */
export const moveTask = (doc: ProjectDocument, uid: number, direction: -1 | 1): boolean => {
  const i = indexOfUid(doc, uid);
  const t = doc.tasks[i]!;
  if (t.outlineLevel === 0) return false;
  const end = subtreeEnd(doc, i);
  if (direction === -1) {
    const prev = previousSibling(doc, i);
    if (!prev) return false;
    const pi = doc.tasks.findIndex((x) => x.uid === prev.uid);
    const block = doc.tasks.splice(i, end - i + 1);
    doc.tasks.splice(pi, 0, ...block);
  } else {
    const nextIndex = end + 1;
    const next = doc.tasks[nextIndex];
    if (!next || next.outlineLevel !== t.outlineLevel || next.parentUid !== t.parentUid) return false;
    const nextEnd = subtreeEnd(doc, nextIndex);
    const block = doc.tasks.splice(nextIndex, nextEnd - nextIndex + 1);
    doc.tasks.splice(i, 0, ...block);
  }
  renumber(doc);
  return true;
};
