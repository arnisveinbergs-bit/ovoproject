import type { CustomFieldKind, IndicatorRule } from '../model/custom.js';
import type { ProjectDocument } from '../model/document.js';
import type { Duration } from '../model/primitives.js';
import type { Task } from '../model/task.js';
import { localToMs } from '../time/instant.js';

/**
 * Uniform access to task fields by key, for columns, filters, sorting and grouping.
 * Built-in keys match the table column names; custom keys are "text1".."text30",
 * "number1".."number20", "date1".."date10", "flag1".."flag20", "cost1".."cost10",
 * "duration1".."duration10", "start1".."start10", "finish1".."finish10", "outlineCode1"..10.
 */
export type FieldKind = 'text' | 'number' | 'date' | 'duration' | 'flag' | 'percent' | 'currency' | 'enum';

export interface FieldDef {
  key: string;
  kind: FieldKind;
  /** Custom field kind and index when this is a Text1-style field. */
  custom?: { kind: CustomFieldKind; index: number };
  /** Enum fields: allowed values (translation keys are `tasks:<enumNs>.<value>`). */
  enumNs?: string;
  editable: boolean;
}

export const CUSTOM_FIELD_COUNTS: Record<CustomFieldKind, number> = { text: 30, number: 20, date: 10, flag: 20, cost: 10, duration: 10, start: 10, finish: 10, outlineCode: 10 };

const CUSTOM_KIND_TO_FIELD: Record<CustomFieldKind, FieldKind> = { text: 'text', number: 'number', date: 'date', flag: 'flag', cost: 'currency', duration: 'duration', start: 'date', finish: 'date', outlineCode: 'text' };

export const BUILTIN_TASK_FIELDS: FieldDef[] = [
  { key: 'id', kind: 'number', editable: false },
  { key: 'indicators', kind: 'text', editable: false },
  { key: 'wbs', kind: 'text', editable: false },
  { key: 'outlineLevel', kind: 'number', editable: false },
  { key: 'name', kind: 'text', editable: true },
  { key: 'duration', kind: 'duration', editable: true },
  { key: 'start', kind: 'date', editable: true },
  { key: 'finish', kind: 'date', editable: true },
  { key: 'predecessors', kind: 'text', editable: true },
  { key: 'successors', kind: 'text', editable: false },
  { key: 'resources', kind: 'text', editable: true },
  { key: 'percentComplete', kind: 'percent', editable: true },
  { key: 'work', kind: 'duration', editable: false },
  { key: 'cost', kind: 'currency', editable: false },
  { key: 'fixedCost', kind: 'currency', editable: true },
  { key: 'constraintType', kind: 'enum', enumNs: 'constraint', editable: false },
  { key: 'constraintDate', kind: 'date', editable: false },
  { key: 'deadline', kind: 'date', editable: false },
  { key: 'totalSlack', kind: 'duration', editable: false },
  { key: 'freeSlack', kind: 'duration', editable: false },
  { key: 'earlyStart', kind: 'date', editable: false },
  { key: 'earlyFinish', kind: 'date', editable: false },
  { key: 'lateStart', kind: 'date', editable: false },
  { key: 'lateFinish', kind: 'date', editable: false },
  { key: 'critical', kind: 'flag', editable: false },
  { key: 'milestone', kind: 'flag', editable: false },
  { key: 'summary', kind: 'flag', editable: false },
  { key: 'active', kind: 'flag', editable: false },
  { key: 'priority', kind: 'number', editable: false },
  { key: 'type', kind: 'enum', enumNs: 'type', editable: false },
  { key: 'mode', kind: 'enum', enumNs: 'mode', editable: false },
  { key: 'notes', kind: 'text', editable: false },
  { key: 'baselineStart', kind: 'date', editable: false },
  { key: 'baselineFinish', kind: 'date', editable: false },
  { key: 'baselineDuration', kind: 'duration', editable: false },
  { key: 'baselineWork', kind: 'duration', editable: false },
  { key: 'baselineCost', kind: 'currency', editable: false },
  { key: 'startVariance', kind: 'duration', editable: false },
  { key: 'finishVariance', kind: 'duration', editable: false },
  { key: 'durationVariance', kind: 'duration', editable: false },
  { key: 'workVariance', kind: 'duration', editable: false },
  { key: 'costVariance', kind: 'currency', editable: false },
  { key: 'actualStart', kind: 'date', editable: false },
  { key: 'actualFinish', kind: 'date', editable: false },
  { key: 'overallocated', kind: 'flag', editable: false },
];

const CUSTOM_RE = /^(text|number|date|flag|cost|duration|start|finish|outlineCode)(\d+)$/;

export const parseCustomKey = (key: string): { kind: CustomFieldKind; index: number } | null => {
  const m = CUSTOM_RE.exec(key);
  if (!m) return null;
  const kind = m[1] as CustomFieldKind;
  const index = Number(m[2]);
  if (index < 1 || index > CUSTOM_FIELD_COUNTS[kind]) return null;
  return { kind, index };
};

export const fieldDef = (key: string): FieldDef | null => {
  const b = BUILTIN_TASK_FIELDS.find((f) => f.key === key);
  if (b) return b;
  const c = parseCustomKey(key);
  if (!c) return null;
  return { key, kind: CUSTOM_KIND_TO_FIELD[c.kind], custom: c, editable: true };
};

/** All custom field keys, in MS Project order. */
export const allCustomFieldKeys = (): string[] => {
  const out: string[] = [];
  for (const kind of Object.keys(CUSTOM_FIELD_COUNTS) as CustomFieldKind[]) for (let i = 1; i <= CUSTOM_FIELD_COUNTS[kind]; i++) out.push(`${kind}${i}`);
  return out;
};

/** Alias of a custom field ("Text30" -> "OvoTaskID") when defined. */
export const customFieldAlias = (doc: ProjectDocument, key: string): string | null => {
  const c = parseCustomKey(key);
  if (!c) return null;
  return doc.customFields.find((f) => f.entity === 'task' && f.kind === c.kind && f.index === c.index)?.alias ?? null;
};

export const setCustomFieldAlias = (key: string, alias: string | null) => (doc: ProjectDocument) => {
  const c = parseCustomKey(key);
  if (!c) return;
  const existing = doc.customFields.find((f) => f.entity === 'task' && f.kind === c.kind && f.index === c.index);
  if (existing) existing.alias = alias;
  else doc.customFields.push({ entity: 'task', kind: c.kind, index: c.index, alias, lookup: [], lookupOnly: false, indicators: [], indicatorsHideValue: true });
};

export type FieldValue = string | number | boolean | Duration | null;

/** Raw value of a field for comparisons (dates as wall-clock strings, durations as objects). */
export const taskFieldValue = (doc: ProjectDocument, t: Task, key: string, baselineIndex = 0): FieldValue => {
  const c = parseCustomKey(key);
  if (c) {
    const bucket = t.custom[c.kind] as Record<string, FieldValue>;
    return bucket[String(c.index)] ?? null;
  }
  const b = t.baselines[String(baselineIndex)];
  switch (key) {
    case 'id':
      return t.id;
    case 'wbs':
      return t.wbs;
    case 'outlineLevel':
      return t.outlineLevel;
    case 'name':
      return t.name;
    case 'duration':
      return t.duration;
    case 'start':
    case 'finish':
    case 'constraintDate':
    case 'deadline':
    case 'earlyStart':
    case 'earlyFinish':
    case 'lateStart':
    case 'lateFinish':
    case 'actualStart':
    case 'actualFinish':
      return t[key];
    case 'percentComplete':
      return t.percentComplete;
    case 'work':
      return t.work;
    case 'cost':
      return t.cost;
    case 'fixedCost':
      return t.fixedCost;
    case 'constraintType':
      return t.constraintType;
    case 'type':
      return t.type;
    case 'mode':
      return t.mode;
    case 'totalSlack':
      return t.totalSlack;
    case 'freeSlack':
      return t.freeSlack;
    case 'critical':
      return t.critical;
    case 'milestone':
      return t.milestone;
    case 'summary':
      return t.summary;
    case 'active':
      return t.active;
    case 'overallocated':
      return t.overallocated;
    case 'priority':
      return t.priority;
    case 'notes':
      return t.notes;
    case 'baselineStart':
      return b?.start ?? null;
    case 'baselineFinish':
      return b?.finish ?? null;
    case 'baselineDuration':
      return b?.duration ?? null;
    case 'baselineWork':
      return b?.work ?? null;
    case 'baselineCost':
      return b?.cost ?? null;
    case 'startVariance':
      return b?.start && t.start ? { minutes: (localToMs(t.start) - localToMs(b.start)) / 60000, unit: 'd' } : null;
    case 'finishVariance':
      return b?.finish && t.finish ? { minutes: (localToMs(t.finish) - localToMs(b.finish)) / 60000, unit: 'd' } : null;
    case 'durationVariance':
      return b?.duration && t.duration ? { minutes: t.duration.minutes - b.duration.minutes, unit: t.duration.unit } : null;
    case 'workVariance':
      return b?.work && t.work ? { minutes: t.work.minutes - b.work.minutes, unit: 'h' } : null;
    case 'costVariance':
      return b?.cost !== null && b?.cost !== undefined && t.cost !== null ? t.cost - b.cost : null;
    case 'predecessors':
      return doc.relations
        .filter((r) => r.successorUid === t.uid)
        .map((r) => doc.tasks.find((x) => x.uid === r.predecessorUid)?.id ?? r.predecessorUid)
        .join(';');
    case 'successors':
      return doc.relations
        .filter((r) => r.predecessorUid === t.uid)
        .map((r) => doc.tasks.find((x) => x.uid === r.successorUid)?.id ?? r.successorUid)
        .join(';');
    case 'resources':
      return doc.assignments
        .filter((a) => a.taskUid === t.uid)
        .map((a) => doc.resources.find((r) => r.uid === a.resourceUid)?.name ?? '')
        .join(', ');
    default:
      return null;
  }
};

/** Comparable scalar: dates as ms, durations as minutes, flags as 0/1, strings lower-cased. */
export const comparable = (v: FieldValue, kind: FieldKind): number | string | null => {
  if (v === null || v === undefined) return null;
  if (typeof v === 'boolean') return v ? 1 : 0;
  if (typeof v === 'number') return v;
  if (typeof v === 'object') return v.minutes;
  if (kind === 'date') return /^\d{4}-\d{2}-\d{2}/.test(v) ? localToMs(v.length === 10 ? `${v}T00:00:00` : v) : null;
  return v.toLowerCase();
};

/** Write a custom field value (typed by the key's kind). */
export const setCustomFieldValue = (uid: number, key: string, value: FieldValue) => (doc: ProjectDocument) => {
  const t = doc.tasks.find((x) => x.uid === uid);
  const c = parseCustomKey(key);
  if (!t || !c) return;
  const bucket = t.custom[c.kind] as Record<string, FieldValue>;
  if (value === null || value === '' || value === false) delete bucket[String(c.index)];
  else bucket[String(c.index)] = value;
};

/** Replace the lookup table of a custom field. */
export const setCustomFieldLookup = (key: string, entries: { value: string; description: string | null }[], lookupOnly: boolean) => (doc: ProjectDocument) => {
  const c = parseCustomKey(key);
  if (!c) return;
  let def = doc.customFields.find((f) => f.entity === 'task' && f.kind === c.kind && f.index === c.index);
  if (!def) {
    def = { entity: 'task', kind: c.kind, index: c.index, alias: null, lookup: [], lookupOnly: false, indicators: [], indicatorsHideValue: true };
    doc.customFields.push(def);
  }
  def.lookup = entries;
  def.lookupOnly = lookupOnly;
};

/** Replace the graphical indicator rules of a custom field. */
export const setCustomFieldIndicators = (key: string, rules: IndicatorRule[], hideValue = true) => (doc: ProjectDocument) => {
  const c = parseCustomKey(key);
  if (!c) return;
  let def = doc.customFields.find((f) => f.entity === 'task' && f.kind === c.kind && f.index === c.index);
  if (!def) {
    def = { entity: 'task', kind: c.kind, index: c.index, alias: null, lookup: [], lookupOnly: false, indicators: [], indicatorsHideValue: true };
    doc.customFields.push(def);
  }
  def.indicators = rules;
  def.indicatorsHideValue = hideValue;
};

export const customFieldDefinition = (doc: ProjectDocument, key: string) => {
  const c = parseCustomKey(key);
  if (!c) return undefined;
  return doc.customFields.find((f) => f.entity === 'task' && f.kind === c.kind && f.index === c.index);
};

const indicatorMatches = (rule: IndicatorRule, raw: FieldValue, kind: FieldKind): boolean => {
  const v = comparable(raw, kind);
  const target = rule.value === null ? null : typeof rule.value === 'boolean' ? (rule.value ? 1 : 0) : typeof rule.value === 'string' && kind !== 'text' && kind !== 'enum' ? comparable(rule.value, kind) : typeof rule.value === 'string' ? rule.value.toLowerCase() : rule.value;
  const target2 = rule.value2 === null ? null : typeof rule.value2 === 'string' ? comparable(rule.value2, kind) : rule.value2;
  switch (rule.op) {
    case 'isEmpty':
      return v === null || v === '';
    case 'notEmpty':
      return !(v === null || v === '');
    case 'contains':
      return typeof v === 'string' && typeof target === 'string' && v.includes(target);
    case 'notContains':
      return !(typeof v === 'string' && typeof target === 'string' && v.includes(target));
    case 'eq':
      return v !== null && v === target;
    case 'ne':
      return v !== target;
    case 'lt':
      return v !== null && target !== null && v < target;
    case 'le':
      return v !== null && target !== null && v <= target;
    case 'gt':
      return v !== null && target !== null && v > target;
    case 'ge':
      return v !== null && target !== null && v >= target;
    case 'between':
      return v !== null && target !== null && target2 !== null && v >= target && v <= target2;
  }
};

/** The graphical indicator to show for a task's custom field value, if any rule matches. */
export const indicatorFor = (doc: ProjectDocument, t: Task, key: string): IndicatorRule | null => {
  const def = customFieldDefinition(doc, key);
  if (!def || def.indicators.length === 0) return null;
  const fd = fieldDef(key);
  if (!fd) return null;
  const raw = taskFieldValue(doc, t, key);
  for (const rule of def.indicators) if (indicatorMatches(rule, raw, fd.kind)) return rule;
  return null;
};
