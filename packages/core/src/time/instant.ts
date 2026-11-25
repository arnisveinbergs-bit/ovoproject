import type { LocalDate, LocalDateTime } from '../model/primitives.js';

/**
 * Wall-clock arithmetic without time zones: a LocalDateTime is mapped to the epoch
 * milliseconds of the same digits read as UTC. Adding 24 h is always one calendar day,
 * which is what MS Project's scheduling assumes.
 */
export type Ms = number;

export const MINUTE_MS = 60_000;
export const HOUR_MS = 3_600_000;
export const DAY_MS = 86_400_000;
export const WEEK_MS = 7 * DAY_MS;

export const localToMs = (value: LocalDateTime): Ms => {
  const y = +value.slice(0, 4);
  const mo = +value.slice(5, 7);
  const d = +value.slice(8, 10);
  const h = +value.slice(11, 13);
  const mi = +value.slice(14, 16);
  const s = value.length >= 19 ? +value.slice(17, 19) : 0;
  return Date.UTC(y, mo - 1, d, h, mi, s);
};

export const dateToMs = (value: LocalDate): Ms => {
  const y = +value.slice(0, 4);
  const mo = +value.slice(5, 7);
  const d = +value.slice(8, 10);
  return Date.UTC(y, mo - 1, d);
};

const p2 = (n: number) => (n < 10 ? `0${n}` : String(n));

/** Rounded to whole seconds. */
export const msToLocal = (ms: Ms): LocalDateTime => {
  const d = new Date(Math.round(ms / 1000) * 1000);
  return `${d.getUTCFullYear()}-${p2(d.getUTCMonth() + 1)}-${p2(d.getUTCDate())}T${p2(d.getUTCHours())}:${p2(d.getUTCMinutes())}:${p2(d.getUTCSeconds())}`;
};

export const msToDate = (ms: Ms): LocalDate => {
  const d = new Date(ms);
  return `${d.getUTCFullYear()}-${p2(d.getUTCMonth() + 1)}-${p2(d.getUTCDate())}`;
};

/** Midnight at the start of the day containing `ms`. */
export const startOfDay = (ms: Ms): Ms => Math.floor(ms / DAY_MS) * DAY_MS;

/** 0 = Monday … 6 = Sunday. */
export const weekdayIndex = (ms: Ms): number => (new Date(ms).getUTCDay() + 6) % 7;

/** "HH:mm" within a day to milliseconds from midnight; "24:00" is a full day. */
export const timeToMs = (t: string): Ms => {
  const h = +t.slice(0, 2);
  const m = +t.slice(3, 5);
  return h * HOUR_MS + m * MINUTE_MS;
};

export const msToTime = (ms: Ms): string => {
  const h = Math.floor(ms / HOUR_MS);
  const m = Math.floor((ms % HOUR_MS) / MINUTE_MS);
  return `${p2(h)}:${p2(m)}`;
};
