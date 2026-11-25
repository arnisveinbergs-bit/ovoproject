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

/** Text shown next to / inside a bar: a task field key or "none". */
export const BarTextSchema = z.string().default('none');

/** Appearance of one bar category (MS Project "Bar Styles"). Colours are CSS hex strings. */
export const BarStyleSchema = z.object({
  fill: z.string(),
  border: z.string(),
  /** Bar height as a share of the row height (0.2–0.9). */
  height: z.number().min(0.2).max(0.9).default(0.55),
  /** Fill pattern: solid or hatched. */
  pattern: z.enum(['solid', 'hatched', 'none']).default('solid'),
  textLeft: BarTextSchema,
  textRight: BarTextSchema,
  textInside: BarTextSchema,
  textTop: BarTextSchema,
  textBottom: BarTextSchema,
});
export type BarStyle = z.infer<typeof BarStyleSchema>;

export const BAR_KINDS = ['task', 'critical', 'summary', 'milestone', 'manual', 'inactive', 'progress', 'baseline', 'slack', 'deadline', 'group'] as const;
export type BarKind = (typeof BAR_KINDS)[number];

const bar = (fill: string, border: string, over: Partial<BarStyle> = {}): BarStyle => ({ fill, border, height: 0.55, pattern: 'solid', textLeft: 'none', textRight: 'none', textInside: 'none', textTop: 'none', textBottom: 'none', ...over });

/** MS Project-like defaults (teal task bars from the OvoTask palette, red critical, black summary). */
export const DEFAULT_BAR_STYLES: Record<BarKind, BarStyle> = {
  task: bar('#0f766e', '#0b5b55', { textRight: 'resources' }),
  critical: bar('#dc2626', '#991b1b', { textRight: 'resources' }),
  summary: bar('#0f172a', '#0f172a', { height: 0.3 }),
  milestone: bar('#0f172a', '#0f172a'),
  manual: bar('#5eead4', '#0f766e', { textRight: 'resources' }),
  inactive: bar('#ffffff', '#94a3b8', { pattern: 'hatched' }),
  progress: bar('#0b3d38', '#0b3d38', { height: 0.2 }),
  baseline: bar('#94a3b8', '#64748b', { height: 0.2 }),
  slack: bar('#0f766e', '#0f766e', { height: 0.08 }),
  deadline: bar('#15803d', '#15803d'),
  group: bar('#475569', '#475569', { height: 0.3 }),
};

export const BarStylesSchema = z.record(z.string(), BarStyleSchema).default({});

/** Per-task overrides (MS Project "Format Bar"). */
export const TaskBarOverrideSchema = z.object({
  fill: z.string().nullable().default(null),
  border: z.string().nullable().default(null),
  pattern: z.enum(['solid', 'hatched', 'none']).nullable().default(null),
});
export type TaskBarOverride = z.infer<typeof TaskBarOverrideSchema>;

export const ViewSettingsSchema = z.object({
  /** Bar styles by kind; missing kinds use `DEFAULT_BAR_STYLES`. */
  barStyles: BarStylesSchema,
  /** Per task uid overrides. */
  taskBars: z.record(z.string(), TaskBarOverrideSchema).default({}),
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
