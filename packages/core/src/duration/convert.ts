import type { Duration, DurationUnit } from '../model/primitives.js';
import { isElapsedUnit } from '../model/primitives.js';
import type { ProjectProperties } from '../model/project.js';

/** The calendar settings a conversion needs (a subset of the project properties). */
export type TimeSettings = Pick<ProjectProperties, 'minutesPerDay' | 'minutesPerWeek' | 'daysPerMonth'>;

export const DEFAULT_TIME_SETTINGS: TimeSettings = {
  minutesPerDay: 480,
  minutesPerWeek: 2400,
  daysPerMonth: 20,
};

const ELAPSED_MINUTES: Record<string, number> = {
  em: 1,
  eh: 60,
  ed: 24 * 60,
  ew: 7 * 24 * 60,
  emo: 30 * 24 * 60,
  ey: 365 * 24 * 60,
};

/** Minutes represented by one unit under the given settings (percent units have none). */
export const minutesPerUnit = (unit: DurationUnit, s: TimeSettings = DEFAULT_TIME_SETTINGS): number => {
  switch (unit) {
    case 'm':
      return 1;
    case 'h':
      return 60;
    case 'd':
      return s.minutesPerDay;
    case 'w':
      return s.minutesPerWeek;
    case 'mo':
      return s.daysPerMonth * s.minutesPerDay;
    case 'y':
      return 12 * s.daysPerMonth * s.minutesPerDay;
    case '%':
    case 'e%':
      return Number.NaN;
    default:
      return ELAPSED_MINUTES[unit] ?? Number.NaN;
  }
};

/** Value of a duration expressed in its own display unit (e.g. 4800 minutes, unit 'd' -> 10). */
export const durationValue = (d: Duration, s: TimeSettings = DEFAULT_TIME_SETTINGS): number => {
  const per = minutesPerUnit(d.unit, s);
  return Number.isNaN(per) ? d.minutes : d.minutes / per;
};

/** Build a duration from a value typed in a unit. */
export const durationOf = (
  value: number,
  unit: DurationUnit,
  s: TimeSettings = DEFAULT_TIME_SETTINGS,
): Duration => {
  const per = minutesPerUnit(unit, s);
  return { minutes: Number.isNaN(per) ? value : value * per, unit };
};

/** Same duration shown in another unit (minutes unchanged). */
export const withUnit = (d: Duration, unit: DurationUnit): Duration => ({ minutes: d.minutes, unit });

export { isElapsedUnit };
