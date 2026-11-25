import type { Duration, DurationUnit } from '../model/primitives.js';
import { type TimeSettings, DEFAULT_TIME_SETTINGS, durationOf } from './convert.js';

/**
 * Unit spellings accepted when the user types a duration. Language packs add their own
 * (e.g. Latvian "d", "ned", "mēn"); these are the English / MS Project ones that always work.
 */
export const DEFAULT_UNIT_ALIASES: Record<string, DurationUnit> = {
  m: 'm',
  min: 'm',
  mins: 'm',
  minute: 'm',
  minutes: 'm',
  h: 'h',
  hr: 'h',
  hrs: 'h',
  hour: 'h',
  hours: 'h',
  d: 'd',
  day: 'd',
  days: 'd',
  w: 'w',
  wk: 'w',
  wks: 'w',
  week: 'w',
  weeks: 'w',
  mo: 'mo',
  mon: 'mo',
  mons: 'mo',
  month: 'mo',
  months: 'mo',
  y: 'y',
  yr: 'y',
  yrs: 'y',
  year: 'y',
  years: 'y',
  em: 'em',
  emin: 'em',
  eh: 'eh',
  ehr: 'eh',
  ed: 'ed',
  eday: 'ed',
  edays: 'ed',
  ew: 'ew',
  ewk: 'ew',
  emo: 'emo',
  emon: 'emo',
  ey: 'ey',
  eyr: 'ey',
  '%': '%',
  'e%': 'e%',
};

/**
 * Parse "10d", "2.5 w", "3 days", "1,5h" (decimal comma allowed) into a duration.
 * Without a unit the default unit is used. Returns null when the text is not a duration.
 */
export const parseDuration = (
  text: string,
  defaultUnit: DurationUnit = 'd',
  settings: TimeSettings = DEFAULT_TIME_SETTINGS,
  aliases: Record<string, DurationUnit> = DEFAULT_UNIT_ALIASES,
): Duration | null => {
  const m = /^\s*(-?\d+(?:[.,]\d+)?)\s*([\p{L}%]*)\s*$/u.exec(text);
  if (!m) return null;
  const value = Number(m[1]!.replace(',', '.'));
  if (!Number.isFinite(value)) return null;
  const unitText = (m[2] ?? '').toLowerCase();
  const unit = unitText === '' ? defaultUnit : aliases[unitText];
  if (!unit) return null;
  return durationOf(value, unit, settings);
};
