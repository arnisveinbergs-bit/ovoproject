import { z } from 'zod';
import { CustomValuesSchema } from './custom.js';
import { DurationSchema, LocalDateTimeSchema } from './primitives.js';

export const ConstraintTypeSchema = z.enum([
  'asSoonAsPossible',
  'asLateAsPossible',
  'mustStartOn',
  'mustFinishOn',
  'startNoEarlierThan',
  'startNoLaterThan',
  'finishNoEarlierThan',
  'finishNoLaterThan',
]);
export type ConstraintType = z.infer<typeof ConstraintTypeSchema>;

export const TaskTypeSchema = z.enum(['fixedUnits', 'fixedDuration', 'fixedWork']);
export type TaskType = z.infer<typeof TaskTypeSchema>;

export const TaskModeSchema = z.enum(['auto', 'manual']);
export type TaskMode = z.infer<typeof TaskModeSchema>;

export const AccrueAtSchema = z.enum(['start', 'prorated', 'end']);
export type AccrueAt = z.infer<typeof AccrueAtSchema>;

/** One saved baseline (Baseline, Baseline1..Baseline10) of a task. */
export const TaskBaselineSchema = z.object({
  start: LocalDateTimeSchema.nullable().default(null),
  finish: LocalDateTimeSchema.nullable().default(null),
  duration: DurationSchema.nullable().default(null),
  work: DurationSchema.nullable().default(null),
  cost: z.number().nullable().default(null),
  fixedCost: z.number().nullable().default(null),
});
export type TaskBaseline = z.infer<typeof TaskBaselineSchema>;

export const HyperlinkSchema = z.object({
  text: z.string().nullable().default(null),
  address: z.string().nullable().default(null),
  subAddress: z.string().nullable().default(null),
});

/**
 * A task row. `uid` is the stable unique id (MS Project Unique ID), `id` the row number.
 * Blank rows (MS Project keeps them) are tasks with `blank: true` and an empty name.
 * All computed scheduling fields (early/late dates, slack, critical) are stored too, so a
 * file can be shown exactly as saved before the scheduler recalculates it.
 */
export const TaskSchema = z.object({
  uid: z.number().int(),
  id: z.number().int(),
  guid: z.string().nullable().default(null),
  name: z.string().default(''),
  blank: z.boolean().default(false),

  // Outline
  outlineLevel: z.number().int().min(0),
  outlineNumber: z.string().nullable().default(null),
  wbs: z.string().nullable().default(null),
  parentUid: z.number().int().nullable().default(null),
  summary: z.boolean().default(false),
  expanded: z.boolean().default(true),

  // Kind and scheduling mode
  milestone: z.boolean().default(false),
  active: z.boolean().default(true),
  mode: TaskModeSchema.default('auto'),
  type: TaskTypeSchema.default('fixedUnits'),
  effortDriven: z.boolean().default(false),
  estimated: z.boolean().default(false),
  recurring: z.boolean().default(false),

  // Dates and durations
  duration: DurationSchema.nullable().default(null),
  start: LocalDateTimeSchema.nullable().default(null),
  finish: LocalDateTimeSchema.nullable().default(null),
  earlyStart: LocalDateTimeSchema.nullable().default(null),
  earlyFinish: LocalDateTimeSchema.nullable().default(null),
  lateStart: LocalDateTimeSchema.nullable().default(null),
  lateFinish: LocalDateTimeSchema.nullable().default(null),
  startSlack: DurationSchema.nullable().default(null),
  finishSlack: DurationSchema.nullable().default(null),
  totalSlack: DurationSchema.nullable().default(null),
  freeSlack: DurationSchema.nullable().default(null),
  critical: z.boolean().default(false),
  /** Some assigned resource is over its max units while this task runs (computed). */
  overallocated: z.boolean().default(false),

  constraintType: ConstraintTypeSchema.default('asSoonAsPossible'),
  constraintDate: LocalDateTimeSchema.nullable().default(null),
  deadline: LocalDateTimeSchema.nullable().default(null),
  calendarUid: z.number().int().nullable().default(null),

  // Progress
  percentComplete: z.number().min(0).max(100).default(0),
  percentWorkComplete: z.number().min(0).max(100).default(0),
  actualStart: LocalDateTimeSchema.nullable().default(null),
  actualFinish: LocalDateTimeSchema.nullable().default(null),
  actualDuration: DurationSchema.nullable().default(null),
  remainingDuration: DurationSchema.nullable().default(null),
  stop: LocalDateTimeSchema.nullable().default(null),
  resume: LocalDateTimeSchema.nullable().default(null),

  // Work and cost
  work: DurationSchema.nullable().default(null),
  actualWork: DurationSchema.nullable().default(null),
  remainingWork: DurationSchema.nullable().default(null),
  cost: z.number().nullable().default(null),
  actualCost: z.number().nullable().default(null),
  remainingCost: z.number().nullable().default(null),
  fixedCost: z.number().nullable().default(null),
  fixedCostAccrual: AccrueAtSchema.default('prorated'),

  // Other
  priority: z.number().int().min(0).max(1000).default(500),
  notes: z.string().nullable().default(null),
  hyperlink: HyperlinkSchema.nullable().default(null),
  createdAt: LocalDateTimeSchema.nullable().default(null),

  /** Baselines keyed by number: "0" is the main baseline, "1".."10" the numbered ones. */
  baselines: z.record(z.string(), TaskBaselineSchema).default({}),
  custom: CustomValuesSchema.default(() => CustomValuesSchema.parse({})),
});
export type Task = z.infer<typeof TaskSchema>;
export type TaskInput = z.input<typeof TaskSchema>;
