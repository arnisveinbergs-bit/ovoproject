import { z } from 'zod';

/** Views in the MS Project sense; `taskSheet` is the Gantt table without the chart. */
export const ViewKindSchema = z.enum(['gantt', 'trackingGantt', 'taskSheet', 'taskUsage', 'resourceSheet', 'resourceUsage', 'network', 'calendar', 'timeline']);
export type ViewKind = z.infer<typeof ViewKindSchema>;

/** A column of a task or resource table: a built-in key or a custom field such as "text30". */
export const ColumnConfigSchema = z.object({
  field: z.string(),
  width: z.number().int().min(24).max(1200),
});
export type ColumnConfig = z.infer<typeof ColumnConfigSchema>;

export const FilterOperatorSchema = z.enum(['eq', 'ne', 'lt', 'le', 'gt', 'ge', 'contains', 'notContains', 'isEmpty', 'notEmpty', 'between']);
export type FilterOperator = z.infer<typeof FilterOperatorSchema>;

export const FilterConditionSchema = z.object({
  field: z.string(),
  op: FilterOperatorSchema,
  value: z.union([z.string(), z.number(), z.boolean(), z.null()]).default(null),
  value2: z.union([z.string(), z.number(), z.null()]).default(null),
  /** How this condition combines with the previous one. */
  join: z.enum(['and', 'or']).default('and'),
});
export type FilterCondition = z.infer<typeof FilterConditionSchema>;

/** Built-in filters (MS Project names) or a custom condition list. */
export const TaskFilterSchema = z.object({
  preset: z.enum(['all', 'active', 'critical', 'milestones', 'summary', 'incomplete', 'completed', 'inProgress', 'late', 'dateRange', 'usingResource', 'custom']).default('all'),
  conditions: z.array(FilterConditionSchema).default([]),
  /** Date range / resource parameters of the presets. */
  from: z.string().nullable().default(null),
  to: z.string().nullable().default(null),
  resourceUid: z.number().int().nullable().default(null),
  /** Keep the summary rows of matching tasks (MS Project "show related summary rows"). */
  showSummaryRows: z.boolean().default(true),
});
export type TaskFilter = z.infer<typeof TaskFilterSchema>;

export const SortKeySchema = z.object({ field: z.string(), descending: z.boolean().default(false) });
export const TaskSortSchema = z.object({
  keys: z.array(SortKeySchema).default([]),
  /** Sort within each summary (keep outline) instead of flattening. */
  keepOutline: z.boolean().default(true),
});
export type TaskSort = z.infer<typeof TaskSortSchema>;

export const TaskGroupSchema = z.object({
  /** Field to group by; null = no grouping. */
  field: z.string().nullable().default(null),
  descending: z.boolean().default(false),
  /** Bucket size for numeric/date fields (e.g. 10 for "% complete" groups of 10, "week" for dates). */
  interval: z.union([z.number(), z.enum(['day', 'week', 'month', 'quarter', 'year'])]).nullable().default(null),
});
export type TaskGroup = z.infer<typeof TaskGroupSchema>;

export const TableSettingsSchema = z.object({
  columns: z.array(ColumnConfigSchema).default([]),
  filter: TaskFilterSchema.default(() => TaskFilterSchema.parse({})),
  sort: TaskSortSchema.default(() => TaskSortSchema.parse({})),
  group: TaskGroupSchema.default(() => TaskGroupSchema.parse({})),
});
export type TableSettings = z.infer<typeof TableSettingsSchema>;

export const ViewSettingsSchema = z.object({
  current: ViewKindSchema.default('gantt'),
  zoomId: z.string().default('months-weeks'),
  tableWidth: z.number().default(620),
  showCritical: z.boolean().default(true),
  showBaseline: z.boolean().default(false),
  showSlack: z.boolean().default(false),
  /** Baseline shown by the Tracking Gantt / variance columns: 0..10. */
  baselineIndex: z.number().int().min(0).max(10).default(0),
  /** Per view tables; a view without an entry uses its defaults. */
  tables: z.record(z.string(), TableSettingsSchema).default({}),
  /** Task uids pinned to the Timeline view. */
  timelineTasks: z.array(z.number().int()).default([]),
});
export type ViewSettings = z.infer<typeof ViewSettingsSchema>;
