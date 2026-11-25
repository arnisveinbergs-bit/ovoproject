import type { Assignment } from '../model/assignment.js';
import type { CostRate } from '../model/resource.js';
import type { ProjectProperties } from '../model/project.js';
import type { Resource } from '../model/resource.js';
import { DAY_MS, MINUTE_MS, localToMs, startOfDay, type Ms } from '../time/instant.js';
import type { WorkingCalendar } from '../time/working-calendar.js';

/** Minutes of work per rate unit under the project settings. */
export const rateUnitMinutes = (unit: CostRate['standardRateUnit'], p: Pick<ProjectProperties, 'minutesPerDay' | 'minutesPerWeek' | 'daysPerMonth'>): number => {
  switch (unit) {
    case 'm':
      return 1;
    case 'h':
      return 60;
    case 'd':
      return p.minutesPerDay;
    case 'w':
      return p.minutesPerWeek;
    case 'mo':
      return p.daysPerMonth * p.minutesPerDay;
    case 'y':
      return 12 * p.daysPerMonth * p.minutesPerDay;
    default:
      return 60;
  }
};

/** The rate entry of a table valid at `at` (the last entry whose `from` is not after it). */
export const rateAt = (resource: Resource, tableIndex: number, at: Ms | null): CostRate | null => {
  const table = resource.costRateTables[tableIndex] ?? resource.costRateTables[0];
  if (!table || table.length === 0) return null;
  let best: CostRate | null = null;
  for (const e of table) {
    const from = e.from ? localToMs(e.from) : Number.NEGATIVE_INFINITY;
    if (at === null || from <= at) best = e;
  }
  return best ?? table[0]!;
};

/** Cost of an assignment given its work (ms) and the resource's rates. */
export const assignmentCost = (
  a: Assignment,
  r: Resource,
  workMs: number,
  at: Ms | null,
  p: Pick<ProjectProperties, 'minutesPerDay' | 'minutesPerWeek' | 'daysPerMonth'>,
): number => {
  if (r.type === 'cost') return a.cost ?? 0;
  const rate = rateAt(r, a.costRateTable, at);
  if (r.type === 'material') {
    const perUnit = rate?.standardRate ?? 0;
    return a.units * perUnit + (rate?.costPerUse ?? 0);
  }
  if (!rate) return 0;
  const perMinute = rate.standardRate / rateUnitMinutes(rate.standardRateUnit, p);
  return (workMs / MINUTE_MS) * perMinute + rate.costPerUse;
};

export interface AllocationDay {
  dayStart: Ms;
  /** Sum of assignment units (percent) on that day. */
  units: number;
  taskUids: number[];
}

/**
 * Over-allocation: for every work resource, sum the units of its assignments per working day
 * and compare with max units. Returns the resources over capacity and the tasks involved.
 */
export const findOverallocations = (
  resources: Iterable<Resource>,
  assignmentsOf: (resourceUid: number) => { assignment: Assignment; taskUid: number; startMs: Ms; finishMs: Ms }[],
  calendarOf: (resource: Resource) => WorkingCalendar,
): { resources: Map<number, AllocationDay[]>; tasks: Set<number> } => {
  const over = new Map<number, AllocationDay[]>();
  const tasks = new Set<number>();
  for (const r of resources) {
    if (r.type !== 'work') continue;
    const max = r.maxUnits ?? 100;
    const cal = calendarOf(r);
    const days = new Map<Ms, AllocationDay>();
    for (const { assignment, taskUid, startMs, finishMs } of assignmentsOf(r.uid)) {
      if (finishMs <= startMs) continue;
      for (let d = startOfDay(startMs); d < finishMs; d += DAY_MS) {
        if (!cal.isWorkingDay(d)) continue;
        // Only days where the assignment actually has working time.
        if (cal.workingMsBetween(Math.max(d, startMs), Math.min(d + DAY_MS, finishMs)) <= 0) continue;
        const slot = days.get(d) ?? days.set(d, { dayStart: d, units: 0, taskUids: [] }).get(d)!;
        slot.units += assignment.units;
        slot.taskUids.push(taskUid);
      }
    }
    const bad = [...days.values()].filter((x) => x.units > max + 1e-6).sort((a, b) => a.dayStart - b.dayStart);
    if (bad.length) {
      over.set(r.uid, bad);
      for (const b of bad) for (const t of b.taskUids) tasks.add(t);
    }
  }
  return { resources: over, tasks };
};
