import type { ProjectDocument } from '../model/document.js';
import type { Task } from '../model/task.js';
import { MINUTE_MS, localToMs } from '../time/instant.js';
import { dateToLocalDateTime } from './dates.js';

/** Baseline save / clear and variance helpers (Tracking Gantt, variance columns). */

export const baselineKey = (index: number) => String(index);

/**
 * Copy the current schedule into baseline `index` (0 = "Baseline", 1..10 numbered) for all
 * tasks or the given uids, as MS Project's "Set baseline" does. Assignments and resources
 * get their baseline work/cost too.
 */
export const saveBaseline = (index = 0, uids: readonly number[] | null = null) => (doc: ProjectDocument) => {
  const key = baselineKey(index);
  const set = uids ? new Set(uids) : null;
  for (const t of doc.tasks) {
    if (t.blank) continue;
    if (set && !set.has(t.uid)) continue;
    t.baselines[key] = {
      start: t.start,
      finish: t.finish,
      duration: t.duration ? { ...t.duration } : null,
      work: t.work ? { ...t.work } : null,
      cost: t.cost,
      fixedCost: t.fixedCost,
    };
  }
  for (const a of doc.assignments) {
    if (set && !set.has(a.taskUid)) continue;
    a.baselines[key] = { start: a.start, finish: a.finish, work: a.work ? { ...a.work } : null, cost: a.cost };
  }
  if (!set) for (const r of doc.resources) r.baselines[key] = { work: r.work ? { ...r.work } : null, cost: r.cost };
  doc.project.baselineDates[key] = dateToLocalDateTime(new Date());
};

export const clearBaseline = (index = 0, uids: readonly number[] | null = null) => (doc: ProjectDocument) => {
  const key = baselineKey(index);
  const set = uids ? new Set(uids) : null;
  for (const t of doc.tasks) if (!set || set.has(t.uid)) delete t.baselines[key];
  for (const a of doc.assignments) if (!set || set.has(a.taskUid)) delete a.baselines[key];
  if (!set) {
    for (const r of doc.resources) delete r.baselines[key];
    delete doc.project.baselineDates[key];
  }
};

export const hasBaseline = (doc: ProjectDocument, index = 0): boolean => {
  const key = baselineKey(index);
  return doc.tasks.some((t) => t.baselines[key]?.start);
};

/** Variances in working minutes / currency against baseline `index`; null when no baseline. */
export const taskVariance = (t: Task, index = 0): { startMin: number | null; finishMin: number | null; durationMin: number | null; workMin: number | null; cost: number | null } => {
  const b = t.baselines[baselineKey(index)];
  if (!b) return { startMin: null, finishMin: null, durationMin: null, workMin: null, cost: null };
  // Start/finish variance as calendar minutes (MS Project shows working time; calendar time is
  // a close and cheap approximation for whole-day differences shown in days).
  const startMin = b.start && t.start ? (localToMs(t.start) - localToMs(b.start)) / MINUTE_MS : null;
  const finishMin = b.finish && t.finish ? (localToMs(t.finish) - localToMs(b.finish)) / MINUTE_MS : null;
  const durationMin = b.duration && t.duration ? t.duration.minutes - b.duration.minutes : null;
  const workMin = b.work && t.work ? t.work.minutes - b.work.minutes : null;
  const cost = b.cost !== null && t.cost !== null ? t.cost - b.cost : null;
  return { startMin, finishMin, durationMin, workMin, cost };
};
