import { customFieldAlias, parseCustomKey, type ProjectDocument } from '@ovoproject/core';
import { i18next } from '@/lib/i18n';

const TASK_COLUMN_KEYS = new Set(['id', 'indicators', 'wbs', 'name', 'duration', 'start', 'finish', 'predecessors', 'successors', 'resources', 'percentComplete', 'work', 'cost', 'fixedCost', 'constraintType', 'constraintDate', 'deadline', 'totalSlack', 'freeSlack', 'baselineStart', 'baselineFinish', 'notes', 'priority', 'type', 'mode', 'active', 'milestone', 'outlineLevel']);

/** Human name of a task field: column key, tableui field, or the custom field's alias / generic name. */
export const fieldLabel = (doc: ProjectDocument, key: string): string => {
  const c = parseCustomKey(key);
  if (c) return customFieldAlias(doc, key) ?? i18next.t(`tableui:field.custom.${c.kind}`, { n: c.index });
  if (TASK_COLUMN_KEYS.has(key)) return i18next.t(`tasks:column.${key}`);
  return i18next.t(`tableui:field.${key}`, { defaultValue: key });
};
