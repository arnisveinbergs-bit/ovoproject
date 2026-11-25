import { z } from 'zod';
import { CustomValuesSchema } from './custom.js';
import { DurationUnitSchema, LocalDateTimeSchema } from './primitives.js';
import { TaskTypeSchema } from './task.js';

export const ScheduleFromSchema = z.enum(['start', 'finish']);

export const WeekDaySchema = z.enum(['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun']);

/** Project-level properties and the scheduling defaults used by the engine. */
export const ProjectPropertiesSchema = z.object({
  name: z.string().nullable().default(null),
  title: z.string().nullable().default(null),
  subject: z.string().nullable().default(null),
  author: z.string().nullable().default(null),
  company: z.string().nullable().default(null),
  manager: z.string().nullable().default(null),
  comments: z.string().nullable().default(null),
  guid: z.string().nullable().default(null),

  startDate: LocalDateTimeSchema.nullable().default(null),
  finishDate: LocalDateTimeSchema.nullable().default(null),
  statusDate: LocalDateTimeSchema.nullable().default(null),
  currentDate: LocalDateTimeSchema.nullable().default(null),
  scheduleFrom: ScheduleFromSchema.default('start'),
  defaultCalendarUid: z.number().int().nullable().default(null),

  currencySymbol: z.string().default('€'),
  currencyCode: z.string().default('EUR'),
  currencyDigits: z.number().int().default(2),
  /** 0 = before, 1 = after, 2 = before with space, 3 = after with space (MS Project values). */
  currencySymbolPosition: z.number().int().default(1),

  weekStartDay: WeekDaySchema.default('mon'),
  fiscalYearStartMonth: z.number().int().min(1).max(12).default(1),
  minutesPerDay: z.number().default(480),
  minutesPerWeek: z.number().default(2400),
  daysPerMonth: z.number().default(20),
  defaultStartTime: z.string().default('08:00'),
  defaultFinishTime: z.string().default('17:00'),

  defaultTaskType: TaskTypeSchema.default('fixedUnits'),
  defaultDurationUnit: DurationUnitSchema.default('d'),
  defaultWorkUnit: DurationUnitSchema.default('h'),
  newTasksEffortDriven: z.boolean().default(false),
  newTasksAreManual: z.boolean().default(false),
  newTasksEstimated: z.boolean().default(true),
  honorConstraints: z.boolean().default(true),
  /** Tasks with total slack at or below this many days are critical. */
  criticalSlackLimitDays: z.number().default(0),
  multipleCriticalPaths: z.boolean().default(false),
  splitsInProgress: z.boolean().default(true),
  autoLink: z.boolean().default(true),

  defaultStandardRate: z.number().default(0),
  defaultOvertimeRate: z.number().default(0),

  /** Dates on which baselines were saved, keyed "0".."10". */
  baselineDates: z.record(z.string(), LocalDateTimeSchema).default({}),

  createdAt: LocalDateTimeSchema.nullable().default(null),
  lastSavedAt: LocalDateTimeSchema.nullable().default(null),
  /** Application that wrote the source file, e.g. "Microsoft Project 16". */
  sourceApplication: z.string().nullable().default(null),

  custom: CustomValuesSchema.default(() => CustomValuesSchema.parse({})),
});
export type ProjectProperties = z.infer<typeof ProjectPropertiesSchema>;
