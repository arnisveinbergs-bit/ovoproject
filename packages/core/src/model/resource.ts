import { z } from 'zod';
import { CustomValuesSchema } from './custom.js';
import { DurationSchema, LocalDateTimeSchema } from './primitives.js';
import { AccrueAtSchema } from './task.js';

export const ResourceTypeSchema = z.enum(['work', 'material', 'cost']);
export type ResourceType = z.infer<typeof ResourceTypeSchema>;

export const RateUnitSchema = z.enum(['m', 'h', 'd', 'w', 'mo', 'y']);

/** One row of a cost rate table: rates valid from `from` (null = beginning) to `to` (null = forever). */
export const CostRateSchema = z.object({
  from: LocalDateTimeSchema.nullable().default(null),
  to: LocalDateTimeSchema.nullable().default(null),
  standardRate: z.number().default(0),
  standardRateUnit: RateUnitSchema.default('h'),
  overtimeRate: z.number().default(0),
  overtimeRateUnit: RateUnitSchema.default('h'),
  costPerUse: z.number().default(0),
});
export type CostRate = z.infer<typeof CostRateSchema>;

export const ResourceBaselineSchema = z.object({
  work: DurationSchema.nullable().default(null),
  cost: z.number().nullable().default(null),
});

export const ResourceSchema = z.object({
  uid: z.number().int(),
  id: z.number().int(),
  guid: z.string().nullable().default(null),
  name: z.string().default(''),
  type: ResourceTypeSchema.default('work'),
  initials: z.string().nullable().default(null),
  email: z.string().nullable().default(null),
  group: z.string().nullable().default(null),
  code: z.string().nullable().default(null),
  materialLabel: z.string().nullable().default(null),
  /** Max units as a percentage (100 = one full-time person). */
  maxUnits: z.number().nullable().default(100),
  /** Cost rate tables A..E (MS Project has five). */
  costRateTables: z.array(z.array(CostRateSchema)).default([]),
  accrueAt: AccrueAtSchema.default('prorated'),
  calendarUid: z.number().int().nullable().default(null),
  active: z.boolean().default(true),
  generic: z.boolean().default(false),
  notes: z.string().nullable().default(null),
  work: DurationSchema.nullable().default(null),
  actualWork: DurationSchema.nullable().default(null),
  remainingWork: DurationSchema.nullable().default(null),
  cost: z.number().nullable().default(null),
  overallocated: z.boolean().default(false),
  baselines: z.record(z.string(), ResourceBaselineSchema).default({}),
  custom: CustomValuesSchema.default(() => CustomValuesSchema.parse({})),
});
export type Resource = z.infer<typeof ResourceSchema>;
