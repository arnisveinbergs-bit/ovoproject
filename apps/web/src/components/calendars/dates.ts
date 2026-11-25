import { DAY_MS, dateToMs, weekdayIndex, type LocalDate, type TimeRange } from '@ovoproject/core';
import { LOCALE_TAGS, fmtDate, type Locale } from '@ovoproject/shared';

/** Helpers for the month view and time-range editors of the Working Time dialog. */

const A_MONDAY = Date.UTC(2024, 0, 1);

const dtfCache = new Map<string, Intl.DateTimeFormat>();
const dtf = (locale: Locale, opts: Intl.DateTimeFormatOptions) => {
  const key = locale + JSON.stringify(opts);
  let f = dtfCache.get(key);
  if (!f) {
    f = new Intl.DateTimeFormat(LOCALE_TAGS[locale], { ...opts, timeZone: 'UTC' });
    dtfCache.set(key, f);
  }
  return f;
};

/** Weekday name for 0 = Monday … 6 = Sunday. */
export const weekdayName = (weekday: number, locale: Locale, width: 'short' | 'long' = 'long'): string =>
  dtf(locale, { weekday: width }).format(new Date(A_MONDAY + weekday * DAY_MS));

/** "January 2026" for the month that starts at `monthStartMs`. */
export const monthTitle = (monthStartMs: number, locale: Locale): string => dtf(locale, { month: 'long', year: 'numeric' }).format(new Date(monthStartMs));

/** Calendar date (YYYY-MM-DD) formatted like the other dates of the app. */
export const fmtLocalDate = (date: LocalDate, locale: Locale): string => fmtDate(`${date}T00:00:00`, locale);

export const startOfMonth = (ms: number): number => {
  const d = new Date(ms);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1);
};

export const addMonths = (monthStartMs: number, months: number): number => {
  const d = new Date(monthStartMs);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + months, 1);
};

/** Six Monday-first weeks (42 day starts) covering the month. */
export const monthGrid = (monthStartMs: number): number[] => {
  const first = monthStartMs - weekdayIndex(monthStartMs) * DAY_MS;
  return Array.from({ length: 42 }, (_, i) => first + i * DAY_MS);
};

export const sameMonth = (dayMs: number, monthStartMs: number): boolean => startOfMonth(dayMs) === monthStartMs;

/** Today's date as a wall-clock day start (the local calendar day, read as UTC midnight). */
export const todayMs = (): number => {
  const now = new Date();
  return Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
};

export const dateMs = (date: LocalDate): number => dateToMs(date);

export const isValidTime = (t: string): boolean => /^([01]\d|2[0-3]):[0-5]\d$/.test(t) || t === '24:00';

/** Normalised, sorted ranges; null when any range is incomplete or ends before it starts. */
export const validRanges = (ranges: readonly TimeRange[]): TimeRange[] | null => {
  const out: TimeRange[] = [];
  for (const r of ranges) {
    if (!isValidTime(r.from) || !isValidTime(r.to) || r.to <= r.from) return null;
    out.push({ from: r.from, to: r.to });
  }
  out.sort((a, b) => (a.from < b.from ? -1 : a.from > b.from ? 1 : 0));
  for (let i = 1; i < out.length; i++) if (out[i]!.from < out[i - 1]!.to) return null;
  return out;
};

export const fmtRanges = (ranges: readonly TimeRange[]): string => ranges.map((r) => `${r.from}–${r.to}`).join(', ');

export const sameRanges = (a: readonly TimeRange[], b: readonly TimeRange[]): boolean =>
  a.length === b.length && a.every((r, i) => r.from === b[i]!.from && r.to === b[i]!.to);

/** A sensible next range after the last one (an afternoon after a morning, for example). */
export const nextRange = (ranges: readonly TimeRange[]): TimeRange => {
  const last = ranges[ranges.length - 1];
  if (!last) return { from: '08:00', to: '12:00' };
  const h = Math.min(23, Number(last.to.slice(0, 2)) + 1);
  const from = `${String(h).padStart(2, '0')}:00`;
  const to = `${String(Math.min(24, h + 4)).padStart(2, '0')}:00`;
  return { from, to: to === '24:00' ? '23:59' : to };
};
