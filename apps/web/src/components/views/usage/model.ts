/**
 * Document-side helpers shared by the Task Usage and Resource Usage views: lookup indexes
 * built once per document, and lazily cached timephased work per assignment, task and
 * resource for the visible time range.
 *
 * Buckets of a day or longer are served from `assignmentWorkByDay` maps (cached per
 * assignment); sub-day buckets (hour zoom) are computed straight from the working calendar,
 * mirroring the flat contour of `assignmentWorkByDay`.
 */
import {
  assignmentWorkByDay,
  localToMs,
  resourceCapacityByDay,
  startOfDay,
  sumByDay,
  timephasedSource,
  type Assignment,
  type Ms,
  type ProjectDocument,
  type Resource,
  type Task,
  type TimephasedSource,
  type WorkingCalendar,
} from '@ovoproject/core';
import { DAY_MS } from '../../gantt/timescale';

const MINUTE_MS = 60_000;
/** Buckets may start up to a quarter before `originMs` (first partial cell); cover that. */
const RANGE_PAD_MS = 92 * DAY_MS;

export interface DocIndex {
  taskByUid: Map<number, Task>;
  resourceByUid: Map<number, Resource>;
  assignmentsByTask: Map<number, Assignment[]>;
  assignmentsByResource: Map<number, Assignment[]>;
  /** Descendant task uids (all levels) per summary task uid, in row order. */
  descendants: Map<number, number[]>;
}

export const buildDocIndex = (doc: ProjectDocument): DocIndex => {
  const taskByUid = new Map<number, Task>();
  const resourceByUid = new Map<number, Resource>();
  const assignmentsByTask = new Map<number, Assignment[]>();
  const assignmentsByResource = new Map<number, Assignment[]>();
  const descendants = new Map<number, number[]>();
  for (const t of doc.tasks) taskByUid.set(t.uid, t);
  for (const r of doc.resources) resourceByUid.set(r.uid, r);
  for (const a of doc.assignments) {
    (assignmentsByTask.get(a.taskUid) ?? assignmentsByTask.set(a.taskUid, []).get(a.taskUid)!).push(a);
    (assignmentsByResource.get(a.resourceUid) ?? assignmentsByResource.set(a.resourceUid, []).get(a.resourceUid)!).push(a);
  }
  // Row order is depth-first: every task is a descendant of the open ancestors on the stack.
  const stack: { uid: number; level: number; list: number[] }[] = [];
  for (const t of doc.tasks) {
    while (stack.length && stack[stack.length - 1]!.level >= t.outlineLevel) stack.pop();
    if (!t.blank) for (const s of stack) s.list.push(t.uid);
    if (t.summary) {
      const list: number[] = [];
      descendants.set(t.uid, list);
      stack.push({ uid: t.uid, level: t.outlineLevel, list });
    }
  }
  return { taskByUid, resourceByUid, assignmentsByTask, assignmentsByResource, descendants };
};

export interface UsageModel {
  /** The document version this model was built for (part of the memo key). */
  version: number;
  doc: ProjectDocument;
  index: DocIndex;
  src: TimephasedSource;
  rangeFrom: Ms;
  rangeTo: Ms;
  assignmentDays: Map<number, Map<Ms, number>>;
  taskDays: Map<number, Map<Ms, number>>;
  resourceDays: Map<number, Map<Ms, number>>;
  capacityDays: Map<number, Map<Ms, number>>;
  taskAssignments: Map<number, Assignment[]>;
}

export const buildUsageModel = (doc: ProjectDocument, version: number, originMs: Ms, endMs: Ms): UsageModel => ({
  version,
  doc,
  index: buildDocIndex(doc),
  src: timephasedSource(doc),
  rangeFrom: startOfDay(originMs - RANGE_PAD_MS),
  rangeTo: endMs + RANGE_PAD_MS,
  assignmentDays: new Map(),
  taskDays: new Map(),
  resourceDays: new Map(),
  capacityDays: new Map(),
  taskAssignments: new Map(),
});

const calendarFor = (m: UsageModel, t: Task | undefined, r: Resource): WorkingCalendar =>
  (t && t.calendarUid !== null ? m.src.calendars.get(t.calendarUid) : undefined) ?? (r.calendarUid !== null ? m.src.calendars.get(r.calendarUid) : undefined) ?? m.src.projectCal;

const assignmentDays = (m: UsageModel, a: Assignment): Map<Ms, number> => {
  let d = m.assignmentDays.get(a.uid);
  if (!d) {
    d = assignmentWorkByDay(m.doc, m.src, a, m.rangeFrom, m.rangeTo);
    m.assignmentDays.set(a.uid, d);
  }
  return d;
};

/** All assignments contributing to a task row: its own for a leaf, its descendants' for a summary. */
export const taskAssignments = (m: UsageModel, taskUid: number): Assignment[] => {
  let list = m.taskAssignments.get(taskUid);
  if (!list) {
    const t = m.index.taskByUid.get(taskUid);
    if (t?.summary) {
      list = [];
      for (const uid of m.index.descendants.get(taskUid) ?? []) {
        const own = m.index.assignmentsByTask.get(uid);
        if (own) list.push(...own);
      }
    } else list = m.index.assignmentsByTask.get(taskUid) ?? [];
    m.taskAssignments.set(taskUid, list);
  }
  return list;
};

const sumDays = (map: Map<Ms, number>, from: Ms, to: Ms): number => {
  let sum = 0;
  for (let d = startOfDay(from); d < to; d += DAY_MS) sum += map.get(d) ?? 0;
  return sum;
};

/** Sub-day work of one assignment in [from, to), straight from the calendar (flat contour). */
const assignmentWorkWithin = (m: UsageModel, a: Assignment, from: Ms, to: Ms): number => {
  const r = m.index.resourceByUid.get(a.resourceUid);
  if (!r || r.type !== 'work' || !a.start || !a.finish) return 0;
  const s = Math.max(localToMs(a.start), from);
  const f = Math.min(localToMs(a.finish), to);
  if (f <= s) return 0;
  const units = a.units > 0 ? a.units / 100 : 1;
  return (calendarFor(m, m.index.taskByUid.get(a.taskUid), r).workingMsBetween(s, f) / MINUTE_MS) * units;
};

const isDayBucket = (from: Ms, to: Ms) => to - from >= DAY_MS;

/** Work minutes of one assignment in a bucket. */
export const assignmentWork = (m: UsageModel, a: Assignment, from: Ms, to: Ms): number =>
  isDayBucket(from, to) ? sumDays(assignmentDays(m, a), from, to) : assignmentWorkWithin(m, a, from, to);

/** Work minutes of a task row (summaries roll up their descendants) in a bucket. */
export const taskWork = (m: UsageModel, taskUid: number, from: Ms, to: Ms): number => {
  const list = taskAssignments(m, taskUid);
  if (!isDayBucket(from, to)) return list.reduce((s, a) => s + assignmentWorkWithin(m, a, from, to), 0);
  let days = m.taskDays.get(taskUid);
  if (!days) {
    days = sumByDay(list.map((a) => assignmentDays(m, a)));
    m.taskDays.set(taskUid, days);
  }
  return sumDays(days, from, to);
};

/** Work minutes of a resource (all its assignments) in a bucket. */
export const resourceWork = (m: UsageModel, resourceUid: number, from: Ms, to: Ms): number => {
  const list = m.index.assignmentsByResource.get(resourceUid) ?? [];
  if (!isDayBucket(from, to)) return list.reduce((s, a) => s + assignmentWorkWithin(m, a, from, to), 0);
  let days = m.resourceDays.get(resourceUid);
  if (!days) {
    days = sumByDay(list.map((a) => assignmentDays(m, a)));
    m.resourceDays.set(resourceUid, days);
  }
  return sumDays(days, from, to);
};

/** Available minutes (× max units) of a work resource in a bucket; 0 for other resource types. */
export const resourceCapacity = (m: UsageModel, resourceUid: number, from: Ms, to: Ms): number => {
  const r = m.index.resourceByUid.get(resourceUid);
  if (!r || r.type !== 'work') return 0;
  if (!isDayBucket(from, to)) {
    const cal = (r.calendarUid !== null ? m.src.calendars.get(r.calendarUid) : undefined) ?? m.src.projectCal;
    return (cal.workingMsBetween(from, to) / MINUTE_MS) * ((r.maxUnits ?? 100) / 100);
  }
  let days = m.capacityDays.get(resourceUid);
  if (!days) {
    days = resourceCapacityByDay(m.doc, m.src, resourceUid, m.rangeFrom, m.rangeTo);
    m.capacityDays.set(resourceUid, days);
  }
  return sumDays(days, from, to);
};
