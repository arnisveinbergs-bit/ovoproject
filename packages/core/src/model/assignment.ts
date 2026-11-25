import { z } from 'zod';
import { CustomValuesSchema } from './custom.js';
import { DurationSchema, LocalDateTimeSchema } from './primitives.js';

export const WorkContourSchema = z.enum([
  'flat',
  'backLoaded',
  'frontLoaded',
  'doublePeak',
  'earlyPeak',
  'latePeak',
  'bell',
  'turtle',
  'contoured',
]);
export type WorkContour = z.infer<typeof WorkContourSchema>;

export const AssignmentBaselineSchema = z.object({
  start: LocalDateTimeSchema.nullable().default(null),
  finish: LocalDateTimeSchema.nullable().default(null),
  work: DurationSchema.nullable().default(null),
  cost: z.number().nullable().default(null),
});

/** A resource assigned to a task. `units` is a percentage (100 = full time). */
export const AssignmentSchema = z.object({
  uid: z.number().int(),
  guid: z.string().nullable().default(null),
  taskUid: z.number().int(),
  resourceUid: z.number().int(),
  units: z.number().default(100),
  work: DurationSchema.nullable().default(null),
  actualWork: DurationSchema.nullable().default(null),
  remainingWork: DurationSchema.nullable().default(null),
  overtimeWork: DurationSchema.nullable().default(null),
  start: LocalDateTimeSchema.nullable().default(null),
  finish: LocalDateTimeSchema.nullable().default(null),
  actualStart: LocalDateTimeSchema.nullable().default(null),
  actualFinish: LocalDateTimeSchema.nullable().default(null),
  /** Assignment delay (leveling delay on the assignment). */
  delay: DurationSchema.nullable().default(null),
  workContour: WorkContourSchema.default('flat'),
  cost: z.number().nullable().default(null),
  actualCost: z.number().nullable().default(null),
  remainingCost: z.number().nullable().default(null),
  costRateTable: z.number().int().min(0).max(4).default(0),
  notes: z.string().nullable().default(null),
  baselines: z.record(z.string(), AssignmentBaselineSchema).default({}),
  custom: CustomValuesSchema.default(() => CustomValuesSchema.parse({})),
});
export type Assignment = z.infer<typeof AssignmentSchema>;
