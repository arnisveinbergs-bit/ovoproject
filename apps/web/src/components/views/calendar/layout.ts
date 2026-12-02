/**
 * Pure layout of the Calendar view, shared with printing: which calendar days a task
 * occupies and how one week's bars pack into lanes. Times are "local epoch milliseconds"
 * (wall clock read as UTC).
 */
import { localToMs, startOfDay, type Task } from '@ovoproject/core';
import { DAY_MS } from '../../gantt/timescale';

export const WEEKS = 6;
/** Day number line inside a cell. */
export const HEADER_H = 22;
export const LANE_H = 20;
export const MORE_H = 18;
export const WEEKDAYS_H = 28;

export interface Segment {
  uid: number;
  /** Day index within the week, 0..6 inclusive. */
  from: number;
  to: number;
  lane: number;
}

export interface WeekLayout {
  weekStartMs: number;
  segments: Segment[];
  /** Hidden (overflowing) task uids per day index. */
  hidden: number[][];
}

export interface DayTask {
  uid: number;
  startDay: number;
  finishDay: number;
}

export const dtf = (localeTag: string, options: Intl.DateTimeFormatOptions): Intl.DateTimeFormat => {
  try {
    return new Intl.DateTimeFormat(localeTag, { ...options, timeZone: 'UTC' });
  } catch {
    return new Intl.DateTimeFormat('en', { ...options, timeZone: 'UTC' });
  }
};

/** First and last calendar day a task occupies; a finish exactly at midnight ends the day before. */
export const taskDays = (task: Task): DayTask | null => {
  if (task.blank || !task.start) return null;
  const startMs = localToMs(task.start);
  const finishMs = task.finish ? localToMs(task.finish) : startMs;
  const startDay = startOfDay(startMs);
  let finishDay = startOfDay(finishMs);
  if (finishMs === finishDay && finishMs > startMs) finishDay -= DAY_MS;
  if (finishDay < startDay) finishDay = startDay;
  return { uid: task.uid, startDay, finishDay };
};

/** Greedy lane packing of one week's segments (longest first within the same start). */
export const packWeek = (weekStartMs: number, days: DayTask[], maxLanes: number): WeekLayout => {
  const weekEnd = weekStartMs + 7 * DAY_MS;
  const segs: Segment[] = [];
  for (const d of days) {
    if (d.finishDay < weekStartMs || d.startDay >= weekEnd) continue;
    const from = Math.max(0, Math.round((d.startDay - weekStartMs) / DAY_MS));
    const to = Math.min(6, Math.round((d.finishDay - weekStartMs) / DAY_MS));
    segs.push({ uid: d.uid, from, to, lane: -1 });
  }
  segs.sort((a, b) => a.from - b.from || b.to - b.from - (a.to - a.from) || a.uid - b.uid);
  const laneEnd: number[] = [];
  for (const s of segs) {
    let lane = laneEnd.findIndex((end) => end < s.from);
    if (lane === -1) {
      lane = laneEnd.length;
      laneEnd.push(s.to);
    } else laneEnd[lane] = s.to;
    s.lane = lane;
  }
  const hidden: number[][] = Array.from({ length: 7 }, () => []);
  for (const s of segs) {
    if (s.lane < maxLanes) continue;
    for (let d = s.from; d <= s.to; d++) hidden[d]!.push(s.uid);
  }
  return { weekStartMs, segments: segs, hidden };
};

/** Month pages (first-of-month local midnight) covering [minMs, maxMs]. */
export const monthsBetween = (minMs: number, maxMs: number): number[] => {
  const a = new Date(minMs);
  const b = new Date(maxMs);
  const out: number[] = [];
  let y = a.getUTCFullYear();
  let m = a.getUTCMonth();
  const endY = b.getUTCFullYear();
  const endM = b.getUTCMonth();
  while (y < endY || (y === endY && m <= endM)) {
    out.push(Date.UTC(y, m, 1));
    m++;
    if (m === 12) {
      m = 0;
      y++;
    }
  }
  return out.length ? out : [Date.UTC(a.getUTCFullYear(), a.getUTCMonth(), 1)];
};
