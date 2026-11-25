import { z } from 'zod';
import { DurationSchema } from './primitives.js';

export const RelationTypeSchema = z.enum(['FS', 'SS', 'FF', 'SF']);
export type RelationType = z.infer<typeof RelationTypeSchema>;

/** A dependency: the successor depends on the predecessor. Negative lag is lead time. */
export const RelationSchema = z.object({
  predecessorUid: z.number().int(),
  successorUid: z.number().int(),
  type: RelationTypeSchema.default('FS'),
  lag: DurationSchema.default({ minutes: 0, unit: 'd' }),
});
export type Relation = z.infer<typeof RelationSchema>;
