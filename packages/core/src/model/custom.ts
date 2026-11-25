import { z } from 'zod';
import { DurationSchema, LocalDateTimeSchema } from './primitives.js';

/**
 * MS Project custom field values, keyed by the field number as a string ("1".."30").
 * Only fields with a value are present. Kept as a plain object so that JSON round-trips are
 * lossless and the OvoTask link (Text30 = OvoTaskID) survives save and load.
 */
export const CustomValuesSchema = z.object({
  text: z.record(z.string(), z.string()).default({}), // Text1..Text30
  number: z.record(z.string(), z.number()).default({}), // Number1..Number20
  date: z.record(z.string(), LocalDateTimeSchema).default({}), // Date1..Date10
  flag: z.record(z.string(), z.boolean()).default({}), // Flag1..Flag20
  cost: z.record(z.string(), z.number()).default({}), // Cost1..Cost10
  duration: z.record(z.string(), DurationSchema).default({}), // Duration1..Duration10
  start: z.record(z.string(), LocalDateTimeSchema).default({}), // Start1..Start10
  finish: z.record(z.string(), LocalDateTimeSchema).default({}), // Finish1..Finish10
  outlineCode: z.record(z.string(), z.string()).default({}), // OutlineCode1..OutlineCode10
});
export type CustomValues = z.infer<typeof CustomValuesSchema>;

export const emptyCustomValues = (): CustomValues => ({
  text: {},
  number: {},
  date: {},
  flag: {},
  cost: {},
  duration: {},
  start: {},
  finish: {},
  outlineCode: {},
});

export const CustomFieldKindSchema = z.enum([
  'text',
  'number',
  'date',
  'flag',
  'cost',
  'duration',
  'start',
  'finish',
  'outlineCode',
]);
export type CustomFieldKind = z.infer<typeof CustomFieldKindSchema>;

export const CustomFieldEntitySchema = z.enum(['task', 'resource', 'assignment']);

export const IndicatorOperatorSchema = z.enum(['eq', 'ne', 'lt', 'le', 'gt', 'ge', 'contains', 'notContains', 'isEmpty', 'notEmpty', 'between']);

/** Graphical indicator rule (MS Project "Graphical Indicators"): the first matching rule wins. */
export const IndicatorRuleSchema = z.object({
  op: IndicatorOperatorSchema,
  value: z.union([z.string(), z.number(), z.boolean(), z.null()]).default(null),
  value2: z.union([z.string(), z.number(), z.null()]).default(null),
  /** Icon name from a fixed set (circle, check, warning, flag, star, arrowUp, arrowDown, dash). */
  icon: z.enum(['circle', 'check', 'warning', 'flag', 'star', 'arrowUp', 'arrowDown', 'dash', 'dot']).default('circle'),
  /** CSS colour (hex). */
  color: z.string().default('#15803d'),
});
export type IndicatorRule = z.infer<typeof IndicatorRuleSchema>;

/** Definition of a custom field that has an alias, a lookup table or indicators ("Text30" -> "OvoTaskID"). */
export const CustomFieldDefinitionSchema = z.object({
  entity: CustomFieldEntitySchema,
  kind: CustomFieldKindSchema,
  index: z.number().int().min(1),
  alias: z.string().nullable().default(null),
  lookup: z
    .array(z.object({ value: z.string(), description: z.string().nullable().default(null) }))
    .default([]),
  /** Only values from the lookup table may be entered. */
  lookupOnly: z.boolean().default(false),
  indicators: z.array(IndicatorRuleSchema).default([]),
  /** Show the indicator instead of the value in tables (MS Project default); false shows both. */
  indicatorsHideValue: z.boolean().default(true),
});
export type CustomFieldDefinition = z.infer<typeof CustomFieldDefinitionSchema>;
