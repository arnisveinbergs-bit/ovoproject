/**
 * Pure timescale helpers for the Gantt renderer.
 *
 * All times are "local epoch milliseconds": a wall-clock date interpreted as UTC. Only
 * `Date.UTC` / `getUTC*` are used here, and every `Intl.DateTimeFormat` is pinned to UTC,
 * so the chart never shifts with the machine's time zone or DST.
 */
import type { TimescaleUnit, ZoomLevel } from './types';

export const DAY_MS = 86_400_000;
export const HOUR_MS = 3_600_000;

/** Zoom levels from coarsest to finest. `id` is stable and safe to persist. */
export const ZOOM_LEVELS: ZoomLevel[] = [
  { id: 'years-quarters', top: 'year', bottom: 'quarter', pxPerDay: 1.5 },
  { id: 'years-months', top: 'year', bottom: 'month', pxPerDay: 3 },
  { id: 'quarters-months', top: 'quarter', bottom: 'month', pxPerDay: 5 },
  { id: 'months-weeks-narrow', top: 'month', bottom: 'week', pxPerDay: 9 },
  { id: 'months-weeks', top: 'month', bottom: 'week', pxPerDay: 14 },
  { id: 'weeks-days-narrow', top: 'week', bottom: 'day', pxPerDay: 28 },
  { id: 'weeks-days', top: 'week', bottom: 'day', pxPerDay: 48 },
  { id: 'days-hours', top: 'day', bottom: 'hour', pxPerDay: 72 },
];

export const DEFAULT_ZOOM: ZoomLevel = ZOOM_LEVELS[6]!;

export const zoomById = (id: string): ZoomLevel | undefined => ZOOM_LEVELS.find((z) => z.id === id);

export const msToX = (ms: number, originMs: number, pxPerDay: number): number => ((ms - originMs) / DAY_MS) * pxPerDay;

export const xToMs = (x: number, originMs: number, pxPerDay: number): number => originMs + (x / pxPerDay) * DAY_MS;

/** Next finer level (or the same level when already at the finest). */
export const zoomIn = (level: ZoomLevel): ZoomLevel => {
  const i = ZOOM_LEVELS.findIndex((z) => z.id === level.id);
  return ZOOM_LEVELS[Math.min(ZOOM_LEVELS.length - 1, i + 1)] ?? level;
};

/** Next coarser level (or the same level when already at the coarsest). */
export const zoomOut = (level: ZoomLevel): ZoomLevel => {
  const i = ZOOM_LEVELS.findIndex((z) => z.id === level.id);
  return ZOOM_LEVELS[Math.max(0, i - 1)] ?? level;
};

/** The finest level at which `spanMs` fits into `availablePx`; the coarsest when none does. */
export const fitZoom = (spanMs: number, availablePx: number): ZoomLevel => {
  const days = Math.max(spanMs, DAY_MS) / DAY_MS;
  for (let i = ZOOM_LEVELS.length - 1; i >= 0; i--) {
    const z = ZOOM_LEVELS[i]!;
    if (days * z.pxPerDay <= availablePx) return z;
  }
  return ZOOM_LEVELS[0]!;
};

/** Snap for dragging: whole hours at the finest zoom, whole days (midnight) otherwise. */
export const snapMs = (ms: number, unit: TimescaleUnit): number => {
  const step = unit === 'hour' ? HOUR_MS : DAY_MS;
  return Math.round(ms / step) * step;
};

/** Midnight (local-as-UTC) of the day containing `ms`. */
export const dayStart = (ms: number): number => Math.floor(ms / DAY_MS) * DAY_MS;

/** Start of the unit containing `ms`. */
export const unitStart = (ms: number, unit: TimescaleUnit, weekStartsOn: 0 | 1 = 1): number => {
  const d = new Date(ms);
  const y = d.getUTCFullYear();
  const m = d.getUTCMonth();
  switch (unit) {
    case 'year':
      return Date.UTC(y, 0, 1);
    case 'halfYear':
      return Date.UTC(y, m < 6 ? 0 : 6, 1);
    case 'quarter':
      return Date.UTC(y, m - (m % 3), 1);
    case 'month':
      return Date.UTC(y, m, 1);
    case 'week': {
      const day = dayStart(ms);
      const dow = new Date(day).getUTCDay(); // 0 = Sunday
      const back = (dow - weekStartsOn + 7) % 7;
      return day - back * DAY_MS;
    }
    case 'day':
      return dayStart(ms);
    case 'hour':
      return Math.floor(ms / HOUR_MS) * HOUR_MS;
  }
};

/** Start of the unit following the one that starts at `startMs`. */
export const unitNext = (startMs: number, unit: TimescaleUnit): number => {
  const d = new Date(startMs);
  const y = d.getUTCFullYear();
  const m = d.getUTCMonth();
  switch (unit) {
    case 'year':
      return Date.UTC(y + 1, 0, 1);
    case 'halfYear':
      return Date.UTC(y, m + 6, 1);
    case 'quarter':
      return Date.UTC(y, m + 3, 1);
    case 'month':
      return Date.UTC(y, m + 1, 1);
    case 'week':
      return startMs + 7 * DAY_MS;
    case 'day':
      return startMs + DAY_MS;
    case 'hour':
      return startMs + HOUR_MS;
  }
};

export interface TierCell {
  startMs: number;
  endMs: number;
  /** Full label, e.g. "Jan 2026", "25 Nov", "T 25". */
  label: string;
  /** Compact label for narrow cells or when the tier above already shows the context, e.g. "Jan", "25". */
  shortLabel: string;
}

const dtfCache = new Map<string, Intl.DateTimeFormat>();
const dtf = (localeTag: string, options: Intl.DateTimeFormatOptions): Intl.DateTimeFormat => {
  const key = localeTag + JSON.stringify(options);
  let f = dtfCache.get(key);
  if (!f) {
    try {
      f = new Intl.DateTimeFormat(localeTag, { ...options, timeZone: 'UTC' });
    } catch {
      f = new Intl.DateTimeFormat('en', { ...options, timeZone: 'UTC' });
    }
    dtfCache.set(key, f);
  }
  return f;
};

/** Both labels of one cell for the given unit. */
export const unitLabels = (startMs: number, unit: TimescaleUnit, localeTag: string): { label: string; shortLabel: string } => {
  const d = new Date(startMs);
  switch (unit) {
    case 'year': {
      const y = dtf(localeTag, { year: 'numeric' }).format(d);
      return { label: y, shortLabel: y };
    }
    case 'halfYear': {
      const h = `H${d.getUTCMonth() < 6 ? 1 : 2}`;
      return { label: `${h} ${dtf(localeTag, { year: 'numeric' }).format(d)}`, shortLabel: h };
    }
    case 'quarter': {
      const q = `Q${Math.floor(d.getUTCMonth() / 3) + 1}`;
      return { label: `${q} ${dtf(localeTag, { year: 'numeric' }).format(d)}`, shortLabel: q };
    }
    case 'month':
      return { label: dtf(localeTag, { month: 'short', year: 'numeric' }).format(d), shortLabel: dtf(localeTag, { month: 'short' }).format(d) };
    case 'week':
      return { label: dtf(localeTag, { day: 'numeric', month: 'short' }).format(d), shortLabel: dtf(localeTag, { day: 'numeric' }).format(d) };
    case 'day': {
      const n = dtf(localeTag, { day: 'numeric' }).format(d);
      const w = dtf(localeTag, { weekday: 'narrow' }).format(d);
      return { label: `${w} ${n}`, shortLabel: n };
    }
    case 'hour':
      return { label: dtf(localeTag, { hour: '2-digit', hourCycle: 'h23' }).format(d), shortLabel: String(d.getUTCHours()).padStart(2, '0') };
  }
};

/**
 * Header cells of one tier covering [fromMs, toMs]. The first cell may start before `fromMs`
 * and the last may end after `toMs`, so the caller can draw partially visible cells.
 */
export const tierCells = (unit: TimescaleUnit, fromMs: number, toMs: number, weekStartsOn: 0 | 1, localeTag = 'en'): TierCell[] => {
  const cells: TierCell[] = [];
  if (!(toMs > fromMs)) return cells;
  let start = unitStart(fromMs, unit, weekStartsOn);
  // Hard cap guards against a runaway loop on absurd ranges (e.g. hours over a century).
  for (let guard = 0; start < toMs && guard < 100_000; guard++) {
    const end = unitNext(start, unit);
    cells.push({ startMs: start, endMs: end, ...unitLabels(start, unit, localeTag) });
    start = end;
  }
  return cells;
};

/** Formats a local-as-UTC instant as a short date (or date and time at the hour zoom). */
export const formatMs = (ms: number, localeTag: string, withTime = false): string =>
  dtf(localeTag, withTime ? { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' } : { day: '2-digit', month: '2-digit', year: 'numeric' }).format(
    new Date(ms),
  );
