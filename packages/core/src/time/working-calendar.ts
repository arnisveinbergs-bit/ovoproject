import type { Calendar, CalendarDay, CalendarException, TimeRange } from '../model/calendar.js';
import type { ProjectDocument } from '../model/document.js';
import { DAY_MS, type Ms, dateToMs, startOfDay, timeToMs, weekdayIndex } from './instant.js';

/** Absolute working interval [from, to) in local epoch ms. */
export type Interval = readonly [from: Ms, to: Ms];

const rangesToIntervals = (dayStart: Ms, hours: readonly TimeRange[]): Interval[] =>
  hours
    .map((r) => [dayStart + timeToMs(r.from), dayStart + (r.to === '00:00' ? DAY_MS : timeToMs(r.to))] as Interval)
    .filter(([a, b]) => b > a)
    .sort((x, y) => x[0] - y[0]);

const matchesRecurrence = (ex: CalendarException, dayStart: Ms): boolean => {
  const rec = ex.recurrence;
  if (!rec) return true;
  const from = dateToMs(ex.from);
  const d = new Date(dayStart);
  switch (rec.type) {
    case 'daily': {
      const days = Math.round((dayStart - from) / DAY_MS);
      return days % rec.frequency === 0;
    }
    case 'weekly': {
      const wd = weekdayIndex(dayStart);
      if (rec.weekDays && !rec.weekDays[wd]) return false;
      const weeks = Math.floor((dayStart - startOfDay(from)) / (7 * DAY_MS));
      return weeks % rec.frequency === 0;
    }
    case 'monthly':
    case 'yearly': {
      if (rec.type === 'yearly' && rec.monthNumber !== undefined && d.getUTCMonth() + 1 !== rec.monthNumber) return false;
      if (rec.dayNumber !== undefined) return d.getUTCDate() === rec.dayNumber;
      if (rec.ordinal !== undefined && rec.weekDay !== undefined) {
        if (weekdayIndex(dayStart) !== rec.weekDay) return false;
        const nth = Math.floor((d.getUTCDate() - 1) / 7) + 1;
        if (rec.ordinal === 5) {
          const next = new Date(dayStart + 7 * DAY_MS);
          return next.getUTCMonth() !== d.getUTCMonth();
        }
        return nth === rec.ordinal;
      }
      return true;
    }
    default:
      return true;
  }
};

/**
 * A calendar resolved against its base calendar, answering working-time questions in
 * absolute time. Results per day are cached, so repeated scheduling passes are cheap.
 */
export class WorkingCalendar {
  private readonly dayCache = new Map<Ms, Interval[]>();

  constructor(
    readonly calendar: Calendar,
    readonly base: WorkingCalendar | null,
  ) {}

  get uid(): number {
    return this.calendar.uid;
  }

  /** Build every calendar of a document, wiring base calendars. */
  static buildAll(doc: ProjectDocument): Map<number, WorkingCalendar> {
    const out = new Map<number, WorkingCalendar>();
    const byUid = new Map(doc.calendars.map((c) => [c.uid, c]));
    const build = (uid: number, stack: Set<number>): WorkingCalendar | null => {
      const existing = out.get(uid);
      if (existing) return existing;
      const cal = byUid.get(uid);
      if (!cal || stack.has(uid)) return null;
      stack.add(uid);
      const base = cal.baseUid === null ? null : build(cal.baseUid, stack);
      const wc = new WorkingCalendar(cal, base);
      out.set(uid, wc);
      return wc;
    };
    for (const c of doc.calendars) build(c.uid, new Set());
    return out;
  }

  /** A 24x7 calendar used when a document has none (elapsed-time fallback). */
  static always(): WorkingCalendar {
    return new WorkingCalendar(
      {
        uid: -1,
        guid: null,
        name: '24 Hours',
        baseUid: null,
        resourceUid: null,
        days: Array.from({ length: 7 }, () => ({ type: 'working' as const, hours: [{ from: '00:00', to: '24:00' }] })),
        exceptions: [],
        workWeeks: [],
      },
      null,
    );
  }

  /** The MS Project default: Monday–Friday 08:00–12:00 and 13:00–17:00. */
  static standard(uid = 1): WorkingCalendar {
    const work: CalendarDay = { type: 'working', hours: [{ from: '08:00', to: '12:00' }, { from: '13:00', to: '17:00' }] };
    const off: CalendarDay = { type: 'nonWorking', hours: [] };
    return new WorkingCalendar(
      { uid, guid: null, name: 'Standard', baseUid: null, resourceUid: null, days: [work, work, work, work, work, off, off], exceptions: [], workWeeks: [] },
      null,
    );
  }

  /** Working intervals of the day starting at `dayStart` (must be a midnight). */
  dayIntervals(dayStart: Ms): Interval[] {
    let cached = this.dayCache.get(dayStart);
    if (!cached) {
      cached = this.computeDay(dayStart);
      this.dayCache.set(dayStart, cached);
    }
    return cached;
  }

  private computeDay(dayStart: Ms): Interval[] {
    const cal = this.calendar;
    // 1. Exceptions (last one wins, as in MS Project where later rows override).
    for (let i = cal.exceptions.length - 1; i >= 0; i--) {
      const ex = cal.exceptions[i]!;
      if (dayStart < dateToMs(ex.from) || dayStart > dateToMs(ex.to)) continue;
      if (!matchesRecurrence(ex, dayStart)) continue;
      return ex.working ? rangesToIntervals(dayStart, ex.hours) : [];
    }
    const wd = weekdayIndex(dayStart);
    // 2. Work weeks.
    for (const ww of cal.workWeeks) {
      if (dayStart < dateToMs(ww.from) || dayStart > dateToMs(ww.to)) continue;
      const day = ww.days[wd]!;
      if (day.type === 'default') break;
      return day.type === 'working' ? rangesToIntervals(dayStart, day.hours) : [];
    }
    // 3. Default week, falling back to the base calendar.
    const day = cal.days[wd]!;
    if (day.type === 'default') return this.base ? this.base.dayIntervals(dayStart) : [];
    return day.type === 'working' ? rangesToIntervals(dayStart, day.hours) : [];
  }

  isWorkingDay(dayStart: Ms): boolean {
    return this.dayIntervals(dayStart).length > 0;
  }

  /** `ms` if it lies inside a working interval, else the start of the next one. */
  nextWorkingTime(ms: Ms): Ms {
    let day = startOfDay(ms);
    for (let guard = 0; guard < 3660; guard++, day += DAY_MS) {
      for (const [from, to] of this.dayIntervals(day)) {
        if (ms >= from && ms < to) return ms;
        if (from > ms) return from;
      }
    }
    return ms;
  }

  /** `ms` if it lies inside a working interval (end inclusive), else the end of the previous one. */
  prevWorkingTime(ms: Ms): Ms {
    let day = startOfDay(ms);
    for (let guard = 0; guard < 3660; guard++, day -= DAY_MS) {
      const ivs = this.dayIntervals(day);
      for (let i = ivs.length - 1; i >= 0; i--) {
        const [from, to] = ivs[i]!;
        if (ms > from && ms <= to) return ms;
        if (to < ms) return to;
      }
    }
    return ms;
  }

  /**
   * Finish of a task that starts at `start` and takes `durationMs` of working time.
   * Zero duration returns `start`. A duration that ends exactly at the end of a working
   * interval finishes there (17:00), not at the next morning.
   */
  addWorkingMs(start: Ms, durationMs: number): Ms {
    if (durationMs <= 0) return start;
    let remaining = durationMs;
    let day = startOfDay(start);
    for (let guard = 0; guard < 36600; guard++, day += DAY_MS) {
      for (const [from, to] of this.dayIntervals(day)) {
        if (to <= start) continue;
        const begin = Math.max(from, start);
        const len = to - begin;
        if (remaining <= len + 1e-6) return begin + remaining;
        remaining -= len;
      }
    }
    return start + remaining;
  }

  /** Start of a task that finishes at `finish` and takes `durationMs` of working time. */
  subtractWorkingMs(finish: Ms, durationMs: number): Ms {
    if (durationMs <= 0) return finish;
    let remaining = durationMs;
    let day = startOfDay(finish);
    for (let guard = 0; guard < 36600; guard++, day -= DAY_MS) {
      const ivs = this.dayIntervals(day);
      for (let i = ivs.length - 1; i >= 0; i--) {
        const [from, to] = ivs[i]!;
        if (from >= finish) continue;
        const end = Math.min(to, finish);
        const len = end - from;
        if (remaining <= len + 1e-6) return end - remaining;
        remaining -= len;
      }
    }
    return finish - remaining;
  }

  /** Working time between two instants (negative when `b` is before `a`). */
  workingMsBetween(a: Ms, b: Ms): number {
    if (b < a) return -this.workingMsBetween(b, a);
    let total = 0;
    let day = startOfDay(a);
    const last = startOfDay(b);
    for (; day <= last; day += DAY_MS) {
      for (const [from, to] of this.dayIntervals(day)) {
        const lo = Math.max(from, a);
        const hi = Math.min(to, b);
        if (hi > lo) total += hi - lo;
      }
    }
    return total;
  }
}
