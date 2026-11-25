import type { Assignment } from '../model/assignment.js';
import type { ProjectDocument } from '../model/document.js';
import { DAY_MS, MINUTE_MS, localToMs, startOfDay, type Ms } from '../time/instant.js';
import { WorkingCalendar } from '../time/working-calendar.js';

/** Timephased work: how an assignment's work spreads over days (flat contour). */

export interface TimephasedSource {
  calendars: Map<number, WorkingCalendar>;
  projectCal: WorkingCalendar;
}

export const timephasedSource = (doc: ProjectDocument): TimephasedSource => {
  const calendars = WorkingCalendar.buildAll(doc);
  const projectCal = (doc.project.defaultCalendarUid !== null ? calendars.get(doc.project.defaultCalendarUid) : undefined) ?? [...calendars.values()].find((c) => c.calendar.baseUid === null) ?? WorkingCalendar.standard();
  return { calendars, projectCal };
};

/**
 * Work minutes of one assignment per calendar day in [fromMs, toMs). Flat contour: the
 * resource's working minutes of each day × units, clipped to the assignment span.
 * Material and cost resources yield no work.
 */
export const assignmentWorkByDay = (doc: ProjectDocument, src: TimephasedSource, a: Assignment, fromMs: Ms, toMs: Ms): Map<Ms, number> => {
  const out = new Map<Ms, number>();
  const r = doc.resources.find((x) => x.uid === a.resourceUid);
  const t = doc.tasks.find((x) => x.uid === a.taskUid);
  if (!r || !t || r.type !== 'work' || !a.start || !a.finish) return out;
  const cal = (t.calendarUid !== null ? src.calendars.get(t.calendarUid) : undefined) ?? (r.calendarUid !== null ? src.calendars.get(r.calendarUid) : undefined) ?? src.projectCal;
  const s = localToMs(a.start);
  const f = localToMs(a.finish);
  const units = a.units > 0 ? a.units / 100 : 1;
  const lo = Math.max(startOfDay(s), startOfDay(fromMs));
  const hi = Math.min(f, toMs);
  for (let d = lo; d < hi; d += DAY_MS) {
    const w = cal.workingMsBetween(Math.max(d, s), Math.min(d + DAY_MS, f));
    if (w > 0) out.set(d, (w / MINUTE_MS) * units);
  }
  return out;
};

/** Sum of the day maps (task = all its assignments, resource = all its assignments). */
export const sumByDay = (maps: Iterable<Map<Ms, number>>): Map<Ms, number> => {
  const out = new Map<Ms, number>();
  for (const m of maps) for (const [d, v] of m) out.set(d, (out.get(d) ?? 0) + v);
  return out;
};

/** Aggregate a day map into buckets given by their start instants (sorted, last bucket ends at `endMs`). */
export const bucketize = (byDay: Map<Ms, number>, bucketStarts: readonly Ms[], endMs: Ms): number[] => {
  const out = new Array<number>(bucketStarts.length).fill(0);
  for (const [d, v] of byDay) {
    if (d < bucketStarts[0]! || d >= endMs) continue;
    let i = bucketStarts.length - 1;
    while (i > 0 && bucketStarts[i]! > d) i--;
    out[i]! += v;
  }
  return out;
};

/** Availability of a work resource per day (minutes × max units) for Resource Usage "remaining availability". */
export const resourceCapacityByDay = (doc: ProjectDocument, src: TimephasedSource, resourceUid: number, fromMs: Ms, toMs: Ms): Map<Ms, number> => {
  const out = new Map<Ms, number>();
  const r = doc.resources.find((x) => x.uid === resourceUid);
  if (!r || r.type !== 'work') return out;
  const cal = (r.calendarUid !== null ? src.calendars.get(r.calendarUid) : undefined) ?? src.projectCal;
  const units = (r.maxUnits ?? 100) / 100;
  for (let d = startOfDay(fromMs); d < toMs; d += DAY_MS) {
    const w = cal.workingMsBetween(d, d + DAY_MS);
    if (w > 0) out.set(d, (w / MINUTE_MS) * units);
  }
  return out;
};
