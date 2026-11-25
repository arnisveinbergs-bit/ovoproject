import { isDraft } from 'immer';
import type { ProjectDocument } from '../model/document.js';
import type { Duration } from '../model/primitives.js';
import type { Relation, RelationType } from '../model/relation.js';
import type { ConstraintType, Task, TaskMode } from '../model/task.js';
import { applySchedule, computeSchedule } from '../scheduler/schedule.js';
import { localToMs, MINUTE_MS } from '../time/instant.js';
import { WorkingCalendar } from '../time/working-calendar.js';
import { deleteTasks, indentTask, insertTaskAfter, insertTaskBefore, moveTask, outdentTask, renumber, type NewTaskOptions } from './structure.js';
import { parsePredecessors, wouldCreateCycle, type LinkParseOptions } from './links.js';

/**
 * Edits that change the schedule. Each is an Immer recipe (`(draft) => void`) for
 * `DocumentSession.update`; every one ends with a recalculation, so the document a user
 * sees is always consistent, as in MS Project with automatic calculation on.
 */

let pendingReschedule = false;

/**
 * Recalculate the schedule. On a plain document this runs immediately. Inside an Immer
 * recipe (a draft) it only flags the session, which recalculates once after the recipe on
 * the finished plain document: `current(draft)` would deep-copy a 5000-task plan, which costs
 * more than the whole scheduling pass.
 */
export const reschedule = (doc: ProjectDocument): number => {
  if (isDraft(doc)) {
    pendingReschedule = true;
    return 0;
  }
  return applySchedule(doc, computeSchedule(doc), doc);
};

/** Read and clear the flag set by `reschedule` during a recipe (used by DocumentSession). */
export const consumePendingReschedule = (): boolean => {
  const v = pendingReschedule;
  pendingReschedule = false;
  return v;
};

const task = (doc: ProjectDocument, uid: number): Task => {
  const t = doc.tasks.find((x) => x.uid === uid);
  if (!t) throw new Error(`task ${uid} not found`);
  return t;
};

/** Rename; a blank row that receives a name becomes a real task with the default duration. */
export const nameTask = (uid: number, name: string) => (doc: ProjectDocument) => {
  const t = task(doc, uid);
  const wasBlank = t.blank;
  t.name = name;
  if (name.trim() === '') return;
  if (wasBlank) {
    t.blank = false;
    if (!t.duration) t.duration = { minutes: doc.project.minutesPerDay, unit: doc.project.defaultDurationUnit };
    t.estimated = doc.project.newTasksEstimated;
    t.mode = doc.project.newTasksAreManual ? 'manual' : 'auto';
    renumber(doc);
    reschedule(doc);
  }
};

export const setDuration = (uid: number, duration: Duration, estimated = false) => (doc: ProjectDocument) => {
  const t = task(doc, uid);
  if (t.summary) return;
  t.duration = duration;
  t.estimated = estimated;
  if (duration.minutes === 0) t.milestone = true;
  else if (t.milestone) t.milestone = false;
  reschedule(doc);
};

/** Typing a start date on an auto task sets a Start No Earlier Than constraint (MS Project). */
export const setStart = (uid: number, start: string) => (doc: ProjectDocument) => {
  const t = task(doc, uid);
  if (t.summary) return;
  if (t.mode === 'manual') t.start = start;
  else {
    t.constraintType = 'startNoEarlierThan';
    t.constraintDate = start;
  }
  reschedule(doc);
};

/** Typing a finish date keeps the start and changes the duration, and sets Finish No Earlier Than. */
export const setFinish = (uid: number, finish: string) => (doc: ProjectDocument) => {
  const t = task(doc, uid);
  if (t.summary) return;
  if (t.mode === 'manual') {
    t.finish = finish;
  } else {
    if (t.start) {
      const cals = WorkingCalendar.buildAll(doc);
      const cal = (t.calendarUid !== null ? cals.get(t.calendarUid) : undefined) ?? (doc.project.defaultCalendarUid !== null ? cals.get(doc.project.defaultCalendarUid) : undefined) ?? WorkingCalendar.standard();
      const minutes = Math.max(0, cal.workingMsBetween(localToMs(t.start), localToMs(finish)) / MINUTE_MS);
      t.duration = { minutes, unit: t.duration?.unit ?? doc.project.defaultDurationUnit };
      t.estimated = false;
      t.milestone = minutes === 0;
    }
    t.constraintType = 'finishNoEarlierThan';
    t.constraintDate = finish;
  }
  reschedule(doc);
};

export const setConstraint = (uid: number, type: ConstraintType, date: string | null) => (doc: ProjectDocument) => {
  const t = task(doc, uid);
  t.constraintType = type;
  t.constraintDate = type === 'asSoonAsPossible' || type === 'asLateAsPossible' ? null : date;
  reschedule(doc);
};

export const setDeadline = (uid: number, deadline: string | null) => (doc: ProjectDocument) => {
  task(doc, uid).deadline = deadline;
  reschedule(doc);
};

export const setTaskMode = (uid: number, mode: TaskMode) => (doc: ProjectDocument) => {
  const t = task(doc, uid);
  t.mode = mode;
  reschedule(doc);
};

export const setMilestone = (uid: number, milestone: boolean) => (doc: ProjectDocument) => {
  const t = task(doc, uid);
  if (t.summary) return;
  t.milestone = milestone;
  if (milestone) t.duration = { minutes: 0, unit: t.duration?.unit ?? doc.project.defaultDurationUnit };
  else if (!t.duration || t.duration.minutes === 0) t.duration = { minutes: doc.project.minutesPerDay, unit: doc.project.defaultDurationUnit };
  reschedule(doc);
};

export const setActive = (uid: number, active: boolean) => (doc: ProjectDocument) => {
  task(doc, uid).active = active;
  reschedule(doc);
};

export const setPercentComplete = (uid: number, percent: number) => (doc: ProjectDocument) => {
  const t = task(doc, uid);
  if (t.summary) return;
  t.percentComplete = Math.max(0, Math.min(100, Math.round(percent)));
  if (t.percentComplete > 0 && !t.actualStart && t.start) t.actualStart = t.start;
  if (t.percentComplete === 0) {
    t.actualStart = null;
    t.actualFinish = null;
  }
  if (t.percentComplete === 100 && t.finish) t.actualFinish = t.finish;
  else t.actualFinish = null;
  reschedule(doc);
};

export const setTaskCalendar = (uid: number, calendarUid: number | null) => (doc: ProjectDocument) => {
  task(doc, uid).calendarUid = calendarUid;
  reschedule(doc);
};

// ---- links --------------------------------------------------------------------------------

export const addRelation = (predecessorUid: number, successorUid: number, type: RelationType = 'FS', lag: Duration = { minutes: 0, unit: 'd' }) => (doc: ProjectDocument) => {
  if (wouldCreateCycle(doc, predecessorUid, successorUid)) throw new Error('cycle');
  const existing = doc.relations.find((r) => r.predecessorUid === predecessorUid && r.successorUid === successorUid);
  if (existing) {
    existing.type = type;
    existing.lag = lag;
  } else doc.relations.push({ predecessorUid, successorUid, type, lag });
  reschedule(doc);
};

export const removeRelation = (predecessorUid: number, successorUid: number) => (doc: ProjectDocument) => {
  doc.relations = doc.relations.filter((r) => !(r.predecessorUid === predecessorUid && r.successorUid === successorUid));
  reschedule(doc);
};

export const updateRelation = (predecessorUid: number, successorUid: number, type: RelationType, lag: Duration) => (doc: ProjectDocument) => {
  const r = doc.relations.find((x) => x.predecessorUid === predecessorUid && x.successorUid === successorUid);
  if (!r) return;
  r.type = type;
  r.lag = lag;
  reschedule(doc);
};

/** Replace a task's predecessors from typed text; returns the tokens that could not be applied. */
export const setPredecessorsFromText = (uid: number, text: string, o: LinkParseOptions = {}) => (doc: ProjectDocument): string[] => {
  const idToUid = (id: number) => doc.tasks.find((t) => t.id === id && !t.blank)?.uid;
  const parsed = parsePredecessors(text, idToUid, { settings: doc.project, defaultLagUnit: doc.project.defaultDurationUnit, ...o });
  const errors = [...parsed.errors];
  const kept: Relation[] = doc.relations.filter((r) => r.successorUid !== uid);
  for (const p of parsed.relations) {
    const trial: ProjectDocument = { ...doc, relations: kept };
    if (wouldCreateCycle(trial, p.predecessorUid, uid)) {
      errors.push(String(doc.tasks.find((t) => t.uid === p.predecessorUid)?.id ?? p.predecessorUid));
      continue;
    }
    kept.push({ ...p, successorUid: uid });
  }
  doc.relations = kept;
  reschedule(doc);
  return errors;
};

/** Link selected tasks in row order with FS (MS Project "Link the selected tasks"). */
export const linkTasksInOrder = (uids: readonly number[]) => (doc: ProjectDocument) => {
  const order = doc.tasks.filter((t) => uids.includes(t.uid) && !t.blank).map((t) => t.uid);
  for (let i = 1; i < order.length; i++) {
    const pred = order[i - 1]!;
    const succ = order[i]!;
    if (wouldCreateCycle(doc, pred, succ)) continue;
    if (!doc.relations.some((r) => r.predecessorUid === pred && r.successorUid === succ)) doc.relations.push({ predecessorUid: pred, successorUid: succ, type: 'FS', lag: { minutes: 0, unit: 'd' } });
  }
  reschedule(doc);
};

export const unlinkTasks = (uids: readonly number[]) => (doc: ProjectDocument) => {
  const set = new Set(uids);
  doc.relations = doc.relations.filter((r) => !(set.has(r.predecessorUid) && set.has(r.successorUid)));
  reschedule(doc);
};

// ---- structure ---------------------------------------------------------------------------

export const insertTask = (beforeUid: number | null, o: NewTaskOptions = {}) => (doc: ProjectDocument): number => {
  const uid = insertTaskBefore(doc, beforeUid, o);
  reschedule(doc);
  return uid;
};

export const appendTaskAfter = (afterUid: number, o: NewTaskOptions = {}) => (doc: ProjectDocument): number => {
  const uid = insertTaskAfter(doc, afterUid, o);
  reschedule(doc);
  return uid;
};

export const removeTasks = (uids: readonly number[]) => (doc: ProjectDocument) => {
  deleteTasks(doc, uids);
  reschedule(doc);
};

export const indent = (uids: readonly number[]) => (doc: ProjectDocument) => {
  let any = false;
  for (const uid of uids) any = indentTask(doc, uid) || any;
  if (any) reschedule(doc);
};

export const outdent = (uids: readonly number[]) => (doc: ProjectDocument) => {
  let any = false;
  for (const uid of [...uids].reverse()) any = outdentTask(doc, uid) || any;
  if (any) reschedule(doc);
};

export const moveUp = (uid: number) => (doc: ProjectDocument) => {
  if (moveTask(doc, uid, -1)) reschedule(doc);
};

export const moveDown = (uid: number) => (doc: ProjectDocument) => {
  if (moveTask(doc, uid, 1)) reschedule(doc);
};

/** Make the structure consistent (ids, WBS, summaries) and reschedule; used after opening a file. */
export const normalizeAndSchedule = (doc: ProjectDocument) => {
  renumber(doc);
  reschedule(doc);
};

export const setProjectStart = (start: string) => (doc: ProjectDocument) => {
  doc.project.startDate = start;
  reschedule(doc);
};
