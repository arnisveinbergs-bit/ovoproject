import { z } from 'zod';

/**
 * Dates and times are "wall clock" values with no time zone, exactly as Microsoft Project
 * stores them (a task that finishes at 17:00 finishes at 17:00 wherever the file is opened).
 * Format: `YYYY-MM-DDTHH:mm:ss`.
 */
export const LocalDateTimeSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/, 'expected YYYY-MM-DDTHH:mm:ss');
export type LocalDateTime = z.infer<typeof LocalDateTimeSchema>;

/** Calendar date without time: `YYYY-MM-DD`. */
export const LocalDateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'expected YYYY-MM-DD');
export type LocalDate = z.infer<typeof LocalDateSchema>;

/** Time of day: `HH:mm`. `24:00` is allowed as the end of a working-time range. */
export const LocalTimeSchema = z.string().regex(/^([01]\d|2[0-4]):[0-5]\d$/, 'expected HH:mm');
export type LocalTime = z.infer<typeof LocalTimeSchema>;

/**
 * Duration display units. `e*` are elapsed units (calendar time, ignoring working hours),
 * `%` and `e%` are the percentage lag units MS Project allows on dependencies.
 */
export const DurationUnitSchema = z.enum([
  'm',
  'h',
  'd',
  'w',
  'mo',
  'y',
  'em',
  'eh',
  'ed',
  'ew',
  'emo',
  'ey',
  '%',
  'e%',
]);
export type DurationUnit = z.infer<typeof DurationUnitSchema>;

/**
 * A duration is always stored in minutes (working minutes for ordinary units, calendar
 * minutes for elapsed units) together with the unit the user typed, which is only used
 * for display. This mirrors how MS Project keeps `Duration` and `DurationFormat`.
 */
export const DurationSchema = z.object({
  minutes: z.number(),
  unit: DurationUnitSchema,
});
export type Duration = z.infer<typeof DurationSchema>;

export const isElapsedUnit = (unit: DurationUnit): boolean => unit.startsWith('e');
