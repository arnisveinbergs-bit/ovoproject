import { z } from 'zod';
import { LocalDateSchema, LocalTimeSchema } from './primitives.js';

export const TimeRangeSchema = z.object({ from: LocalTimeSchema, to: LocalTimeSchema });
export type TimeRange = z.infer<typeof TimeRangeSchema>;

export const DayTypeSchema = z.enum(['working', 'nonWorking', 'default']);
export type DayType = z.infer<typeof DayTypeSchema>;

/** Working time of one weekday. `default` means "as in the base calendar". */
export const CalendarDaySchema = z.object({
  type: DayTypeSchema,
  hours: z.array(TimeRangeSchema).default([]),
});
export type CalendarDay = z.infer<typeof CalendarDaySchema>;

export const RecurrenceTypeSchema = z.enum(['daily', 'weekly', 'monthly', 'yearly']);

/** Recurrence of a calendar exception (MS Project "Recurrence pattern"). */
export const ExceptionRecurrenceSchema = z.object({
  type: RecurrenceTypeSchema,
  frequency: z.number().int().min(1).default(1),
  /** Weekly: days Monday..Sunday. */
  weekDays: z.array(z.boolean()).length(7).optional(),
  /** Monthly/yearly by date. */
  dayNumber: z.number().int().optional(),
  monthNumber: z.number().int().optional(),
  /** Monthly/yearly relative ("second Tuesday"): ordinal 1..5 (5 = last), weekday 0..6 (Mon..Sun). */
  ordinal: z.number().int().optional(),
  weekDay: z.number().int().optional(),
  occurrences: z.number().int().optional(),
});

export const CalendarExceptionSchema = z.object({
  name: z.string().nullable().default(null),
  from: LocalDateSchema,
  to: LocalDateSchema,
  working: z.boolean().default(false),
  hours: z.array(TimeRangeSchema).default([]),
  recurrence: ExceptionRecurrenceSchema.nullable().default(null),
});
export type CalendarException = z.infer<typeof CalendarExceptionSchema>;

/** An alternative work week valid for a date range. Days are Monday..Sunday. */
export const WorkWeekSchema = z.object({
  name: z.string().nullable().default(null),
  from: LocalDateSchema,
  to: LocalDateSchema,
  days: z.array(CalendarDaySchema).length(7),
});
export type WorkWeek = z.infer<typeof WorkWeekSchema>;

export const CalendarSchema = z.object({
  uid: z.number().int(),
  guid: z.string().nullable().default(null),
  name: z.string(),
  /** Base calendar; null for base calendars such as "Standard". */
  baseUid: z.number().int().nullable().default(null),
  /** Resource whose personal calendar this is, if any. */
  resourceUid: z.number().int().nullable().default(null),
  /** Monday..Sunday. */
  days: z.array(CalendarDaySchema).length(7),
  exceptions: z.array(CalendarExceptionSchema).default([]),
  workWeeks: z.array(WorkWeekSchema).default([]),
});
export type Calendar = z.infer<typeof CalendarSchema>;
