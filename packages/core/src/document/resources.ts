import type { Assignment } from '../model/assignment.js';
import { emptyCustomValues } from '../model/custom.js';
import type { ProjectDocument } from '../model/document.js';
import type { Resource, ResourceType } from '../model/resource.js';
import { MINUTE_MS } from '../time/instant.js';
import { reschedule } from './task-edits.js';

/** Edits for resources and assignments (Resource Sheet, "Resource names" column, Task Information). */

const nextResourceUid = (doc: ProjectDocument) => doc.resources.reduce((m, r) => Math.max(m, r.uid), 0) + 1;
const nextAssignmentUid = (doc: ProjectDocument) => doc.assignments.reduce((m, a) => Math.max(m, a.uid), 0) + 1;
const nextCalendarUid = (doc: ProjectDocument) => doc.calendars.reduce((m, c) => Math.max(m, c.uid), 0) + 1;

export interface NewResourceOptions {
  name: string;
  type?: ResourceType;
  initials?: string | null;
  email?: string | null;
  maxUnits?: number | null;
  standardRate?: number;
  standardRateUnit?: 'm' | 'h' | 'd' | 'w' | 'mo' | 'y';
  costPerUse?: number;
  materialLabel?: string | null;
}

export const makeResource = (doc: ProjectDocument, uid: number, o: NewResourceOptions): Resource => ({
  uid,
  id: doc.resources.length + 1,
  guid: null,
  name: o.name,
  type: o.type ?? 'work',
  initials: o.initials ?? (o.name.trim() ? o.name.trim()[0]!.toUpperCase() : null),
  email: o.email ?? null,
  group: null,
  code: null,
  materialLabel: o.materialLabel ?? null,
  maxUnits: o.type === 'material' || o.type === 'cost' ? null : (o.maxUnits ?? 100),
  costRateTables:
    o.standardRate || o.costPerUse
      ? [[{ from: null, to: null, standardRate: o.standardRate ?? 0, standardRateUnit: o.standardRateUnit ?? 'h', overtimeRate: 0, overtimeRateUnit: 'h', costPerUse: o.costPerUse ?? 0 }]]
      : [],
  accrueAt: 'prorated',
  calendarUid: null,
  active: true,
  generic: false,
  notes: null,
  work: null,
  actualWork: null,
  remainingWork: null,
  cost: null,
  overallocated: false,
  baselines: {},
  custom: emptyCustomValues(),
});

/** Renumber resource ids 1..n in list order. */
const renumberResources = (doc: ProjectDocument) => {
  doc.resources.forEach((r, i) => {
    r.id = i + 1;
  });
};

/**
 * Add a work resource with its own calendar derived from the project calendar (MS Project
 * creates one per resource). Returns the new uid.
 */
export const addResource = (o: NewResourceOptions) => (doc: ProjectDocument): number => {
  const uid = nextResourceUid(doc);
  const r = makeResource(doc, uid, o);
  if (r.type === 'work') {
    const baseUid = doc.project.defaultCalendarUid ?? doc.calendars.find((c) => c.baseUid === null)?.uid ?? null;
    if (baseUid !== null) {
      const calUid = nextCalendarUid(doc);
      doc.calendars.push({
        uid: calUid,
        guid: null,
        name: r.name,
        baseUid,
        resourceUid: uid,
        days: Array.from({ length: 7 }, () => ({ type: 'default' as const, hours: [] })),
        exceptions: [],
        workWeeks: [],
      });
      r.calendarUid = calUid;
    }
  }
  doc.resources.push(r);
  renumberResources(doc);
  reschedule(doc);
  return uid;
};

export type ResourcePatch = Partial<Pick<Resource, 'name' | 'type' | 'initials' | 'email' | 'group' | 'code' | 'materialLabel' | 'maxUnits' | 'accrueAt' | 'calendarUid' | 'active' | 'generic' | 'notes'>> & {
  standardRate?: number;
  standardRateUnit?: 'm' | 'h' | 'd' | 'w' | 'mo' | 'y';
  overtimeRate?: number;
  costPerUse?: number;
};

export const updateResource = (uid: number, patch: ResourcePatch) => (doc: ProjectDocument) => {
  const r = doc.resources.find((x) => x.uid === uid);
  if (!r) throw new Error(`resource ${uid} not found`);
  const { standardRate, standardRateUnit, overtimeRate, costPerUse, ...plain } = patch;
  Object.assign(r, plain);
  if (plain.name !== undefined) {
    const cal = doc.calendars.find((c) => c.resourceUid === uid);
    if (cal) cal.name = plain.name;
  }
  if (standardRate !== undefined || standardRateUnit !== undefined || overtimeRate !== undefined || costPerUse !== undefined) {
    if (!r.costRateTables[0] || r.costRateTables[0].length === 0) {
      r.costRateTables = [[{ from: null, to: null, standardRate: 0, standardRateUnit: 'h', overtimeRate: 0, overtimeRateUnit: 'h', costPerUse: 0 }]];
    }
    const e = r.costRateTables[0]![0]!;
    if (standardRate !== undefined) e.standardRate = standardRate;
    if (standardRateUnit !== undefined) e.standardRateUnit = standardRateUnit;
    if (overtimeRate !== undefined) e.overtimeRate = overtimeRate;
    if (costPerUse !== undefined) e.costPerUse = costPerUse;
  }
  if (r.type !== 'work') r.maxUnits = null;
  else if (r.maxUnits === null) r.maxUnits = 100;
  reschedule(doc);
};

/** Delete resources with their assignments and personal calendars. */
export const deleteResources = (uids: readonly number[]) => (doc: ProjectDocument) => {
  const set = new Set(uids);
  doc.resources = doc.resources.filter((r) => !set.has(r.uid));
  doc.assignments = doc.assignments.filter((a) => !set.has(a.resourceUid));
  doc.calendars = doc.calendars.filter((c) => c.resourceUid === null || !set.has(c.resourceUid));
  renumberResources(doc);
  reschedule(doc);
};

export const makeAssignment = (uid: number, taskUid: number, resourceUid: number, units: number): Assignment => ({
  uid,
  guid: null,
  taskUid,
  resourceUid,
  units,
  work: null,
  actualWork: null,
  remainingWork: null,
  overtimeWork: null,
  start: null,
  finish: null,
  actualStart: null,
  actualFinish: null,
  delay: null,
  workContour: 'flat',
  cost: null,
  actualCost: null,
  remainingCost: null,
  costRateTable: 0,
  notes: null,
  baselines: {},
  custom: emptyCustomValues(),
});

const totalUnits = (doc: ProjectDocument, taskUid: number, except?: number) =>
  doc.assignments.filter((a) => a.taskUid === taskUid && a.uid !== except && doc.resources.find((r) => r.uid === a.resourceUid)?.type === 'work').reduce((s, a) => s + a.units, 0);

/**
 * Assign a resource (units in percent for work resources, quantity for material). Effort-driven
 * fixed-units/fixed-work tasks keep their total work, so adding people shortens the duration.
 */
export const assignResource = (taskUid: number, resourceUid: number, units = 100) => (doc: ProjectDocument): number => {
  const t = doc.tasks.find((x) => x.uid === taskUid);
  const r = doc.resources.find((x) => x.uid === resourceUid);
  if (!t || !r || t.summary) throw new Error('invalid assignment');
  const existing = doc.assignments.find((a) => a.taskUid === taskUid && a.resourceUid === resourceUid);
  if (existing) {
    existing.units = units;
    reschedule(doc);
    return existing.uid;
  }
  const beforeUnits = totalUnits(doc, taskUid);
  const uid = nextAssignmentUid(doc);
  doc.assignments.push(makeAssignment(uid, taskUid, resourceUid, units));
  if (r.type === 'work' && t.effortDriven && t.type !== 'fixedDuration' && beforeUnits > 0 && t.duration) {
    const afterUnits = beforeUnits + units;
    t.duration = { ...t.duration, minutes: (t.duration.minutes * beforeUnits) / afterUnits };
  }
  reschedule(doc);
  return uid;
};

export const unassignResource = (taskUid: number, resourceUid: number) => (doc: ProjectDocument) => {
  const t = doc.tasks.find((x) => x.uid === taskUid);
  const a = doc.assignments.find((x) => x.taskUid === taskUid && x.resourceUid === resourceUid);
  if (!t || !a) return;
  const r = doc.resources.find((x) => x.uid === resourceUid);
  const beforeUnits = totalUnits(doc, taskUid);
  doc.assignments = doc.assignments.filter((x) => x.uid !== a.uid);
  if (r?.type === 'work' && t.effortDriven && t.type !== 'fixedDuration' && t.duration && beforeUnits > a.units) {
    t.duration = { ...t.duration, minutes: (t.duration.minutes * beforeUnits) / (beforeUnits - a.units) };
  }
  reschedule(doc);
};

/**
 * Change units: fixed duration keeps the duration (work changes), fixed work and fixed units
 * keep the work (duration changes) — the MS Project scheduling triangle.
 */
export const setAssignmentUnits = (assignmentUid: number, units: number) => (doc: ProjectDocument) => {
  const a = doc.assignments.find((x) => x.uid === assignmentUid);
  if (!a) return;
  const t = doc.tasks.find((x) => x.uid === a.taskUid);
  const r = doc.resources.find((x) => x.uid === a.resourceUid);
  if (t && r?.type === 'work' && t.type !== 'fixedDuration' && t.duration && a.units > 0 && units > 0) {
    const before = totalUnits(doc, t.uid);
    const after = before - a.units + units;
    if (after > 0) t.duration = { ...t.duration, minutes: (t.duration.minutes * before) / after };
  }
  a.units = units;
  reschedule(doc);
};

/** Set the task's total work: fixed units/work tasks change duration, fixed duration changes units. */
export const setTaskWork = (taskUid: number, workMinutes: number) => (doc: ProjectDocument) => {
  const t = doc.tasks.find((x) => x.uid === taskUid);
  if (!t || t.summary) return;
  const workers = doc.assignments.filter((a) => a.taskUid === taskUid && doc.resources.find((r) => r.uid === a.resourceUid)?.type === 'work');
  const units = workers.reduce((s, a) => s + a.units, 0) / 100;
  if (workers.length === 0 || units <= 0) {
    t.work = { minutes: workMinutes, unit: t.work?.unit ?? 'h' };
    reschedule(doc);
    return;
  }
  if (t.type === 'fixedDuration') {
    const current = t.duration ? t.duration.minutes * units : 0;
    if (current > 0) for (const a of workers) a.units = (a.units * workMinutes) / current;
  } else {
    t.duration = { minutes: workMinutes / units, unit: t.duration?.unit ?? doc.project.defaultDurationUnit };
  }
  reschedule(doc);
};

export const setAssignmentCost = (assignmentUid: number, cost: number) => (doc: ProjectDocument) => {
  const a = doc.assignments.find((x) => x.uid === assignmentUid);
  if (!a) return;
  a.cost = cost;
  reschedule(doc);
};

export interface ResourceNamesParse {
  /** Resolved (name, units) pairs; `resourceUid` null means a new resource would be created. */
  entries: { name: string; units: number; resourceUid: number | null }[];
  errors: string[];
}

/** Parse "Anna[50%]; Steel[10]; Bob" (';' or ',' separated; units in brackets, % optional). */
export const parseResourceNames = (text: string, resources: readonly Resource[]): ResourceNamesParse => {
  const out: ResourceNamesParse = { entries: [], errors: [] };
  for (const raw of text.split(/[;,]/)) {
    const token = raw.trim();
    if (!token) continue;
    const m = /^(.*?)\s*(?:\[\s*([\d.,]+)\s*(%?)\s*\])?$/u.exec(token);
    if (!m || !m[1]) {
      out.errors.push(token);
      continue;
    }
    const name = m[1].trim();
    const r = resources.find((x) => x.name.toLowerCase() === name.toLowerCase());
    let units = r?.type === 'material' ? 1 : 100;
    if (m[2]) {
      const n = Number(m[2].replace(',', '.'));
      if (!Number.isFinite(n)) {
        out.errors.push(token);
        continue;
      }
      units = n;
    }
    out.entries.push({ name, units, resourceUid: r?.uid ?? null });
  }
  return out;
};

/** Replace a task's assignments from typed text; unknown names become new work resources. */
export const setResourceNamesFromText = (taskUid: number, text: string) => (doc: ProjectDocument): string[] => {
  const parsed = parseResourceNames(text, doc.resources);
  const keep = new Set<number>();
  for (const e of parsed.entries) {
    let uid = e.resourceUid;
    if (uid === null) {
      uid = addResource({ name: e.name })(doc);
    }
    keep.add(uid);
    const existing = doc.assignments.find((a) => a.taskUid === taskUid && a.resourceUid === uid);
    if (existing) existing.units = e.units;
    else doc.assignments.push(makeAssignment(nextAssignmentUid(doc), taskUid, uid, e.units));
  }
  doc.assignments = doc.assignments.filter((a) => a.taskUid !== taskUid || keep.has(a.resourceUid));
  reschedule(doc);
  return parsed.errors;
};

/** "Anna[50%], Steel[10 kg]" style text for the Resource names column. */
export const formatResourceNames = (doc: ProjectDocument, taskUid: number, fmtNumber: (v: number) => string): string => {
  const byUid = new Map(doc.resources.map((r) => [r.uid, r]));
  return doc.assignments
    .filter((a) => a.taskUid === taskUid)
    .map((a) => {
      const r = byUid.get(a.resourceUid);
      if (!r) return null;
      if (r.type === 'material') return `${r.name}[${fmtNumber(a.units)}${r.materialLabel ? ' ' + r.materialLabel : ''}]`;
      if (r.type === 'cost') return r.name;
      return a.units === 100 ? r.name : `${r.name}[${fmtNumber(a.units)}%]`;
    })
    .filter((x): x is string => x !== null)
    .join(', ');
};

export const workMinutesToMs = (minutes: number) => minutes * MINUTE_MS;
