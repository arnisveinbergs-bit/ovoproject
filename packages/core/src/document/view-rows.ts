import type { ProjectDocument } from '../model/document.js';
import type { Task } from '../model/task.js';
import type { TableSettings, TaskFilter, TaskGroup, TaskSort } from '../model/view.js';
import { DAY_MS, localToMs, msToDate, msToLocal, startOfDay, weekdayIndex } from '../time/instant.js';
import { comparable, fieldDef, taskFieldValue, type FieldValue } from './fields.js';

/** A row of a task view: a task or a group header. */
export type DisplayRow =
  | { kind: 'task'; task: Task; depth: number; key: string }
  | {
      kind: 'group';
      key: string;
      label: string;
      /** Raw group value (for formatting by the UI). */
      value: FieldValue;
      field: string;
      depth: number;
      expanded: boolean;
      count: number;
      /** Roll-ups over the grouped tasks. */
      start: string | null;
      finish: string | null;
      workMinutes: number;
      cost: number;
      percentComplete: number;
    };

export interface ViewRowsOptions {
  /** Collapsed group keys (UI state). */
  collapsedGroups?: ReadonlySet<string>;
  /** Baseline used by variance fields. */
  baselineIndex?: number;
  /** "Today" for the Late filter. */
  nowMs?: number;
}

const matchesPreset = (doc: ProjectDocument, t: Task, f: TaskFilter, nowMs: number): boolean => {
  switch (f.preset) {
    case 'all':
      return true;
    case 'active':
      return t.active;
    case 'critical':
      return t.critical;
    case 'milestones':
      return t.milestone;
    case 'summary':
      return t.summary;
    case 'incomplete':
      return !t.summary && t.percentComplete < 100;
    case 'completed':
      return !t.summary && t.percentComplete >= 100;
    case 'inProgress':
      return !t.summary && t.percentComplete > 0 && t.percentComplete < 100;
    case 'late': {
      // Should have finished or progressed by now (status date or today) and has not.
      const status = doc.project.statusDate ? localToMs(doc.project.statusDate) : nowMs;
      if (t.summary || t.percentComplete >= 100 || !t.finish) return false;
      return localToMs(t.finish) < status;
    }
    case 'dateRange': {
      const from = f.from ? localToMs(f.from) : Number.NEGATIVE_INFINITY;
      const to = f.to ? localToMs(f.to) : Number.POSITIVE_INFINITY;
      if (!t.start || !t.finish) return false;
      return localToMs(t.start) <= to && localToMs(t.finish) >= from;
    }
    case 'usingResource':
      return f.resourceUid !== null && doc.assignments.some((a) => a.taskUid === t.uid && a.resourceUid === f.resourceUid);
    case 'custom':
      return true;
  }
};

const matchesCondition = (doc: ProjectDocument, t: Task, c: TaskFilter['conditions'][number], baselineIndex: number): boolean => {
  const def = fieldDef(c.field);
  if (!def) return true;
  const raw = taskFieldValue(doc, t, c.field, baselineIndex);
  const v = comparable(raw, def.kind);
  const target = c.value === null ? null : typeof c.value === 'string' && def.kind !== 'text' && def.kind !== 'enum' ? comparable(c.value, def.kind) : typeof c.value === 'boolean' ? (c.value ? 1 : 0) : typeof c.value === 'string' ? c.value.toLowerCase() : c.value;
  const target2 = c.value2 === null ? null : typeof c.value2 === 'string' ? comparable(c.value2, def.kind) : c.value2;
  switch (c.op) {
    case 'isEmpty':
      return v === null || v === '';
    case 'notEmpty':
      return !(v === null || v === '');
    case 'contains':
      return typeof v === 'string' && typeof target === 'string' && v.includes(target);
    case 'notContains':
      return !(typeof v === 'string' && typeof target === 'string' && v.includes(target));
    case 'eq':
      return v === target || (typeof v === 'string' && typeof target === 'string' && v === target);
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

export const taskMatchesFilter = (doc: ProjectDocument, t: Task, f: TaskFilter, baselineIndex = 0, nowMs = Date.now()): boolean => {
  if (t.blank) return f.preset === 'all' && f.conditions.length === 0;
  if (!matchesPreset(doc, t, f, nowMs)) return false;
  if (f.conditions.length === 0) return true;
  let result = matchesCondition(doc, t, f.conditions[0]!, baselineIndex);
  for (let i = 1; i < f.conditions.length; i++) {
    const c = f.conditions[i]!;
    const m = matchesCondition(doc, t, c, baselineIndex);
    result = c.join === 'or' ? result || m : result && m;
  }
  return result;
};

const compareTasks = (doc: ProjectDocument, sort: TaskSort, baselineIndex: number) => (a: Task, b: Task): number => {
  for (const k of sort.keys) {
    const def = fieldDef(k.field);
    if (!def) continue;
    const va = comparable(taskFieldValue(doc, a, k.field, baselineIndex), def.kind);
    const vb = comparable(taskFieldValue(doc, b, k.field, baselineIndex), def.kind);
    let c = 0;
    if (va === null && vb === null) c = 0;
    else if (va === null) c = 1;
    else if (vb === null) c = -1;
    else if (typeof va === 'string' && typeof vb === 'string') c = va.localeCompare(vb);
    else c = (va as number) < (vb as number) ? -1 : va === vb ? 0 : 1;
    if (c !== 0) return k.descending ? -c : c;
  }
  return a.id - b.id;
};

/** Sort keeping the outline: children are sorted within their parent, subtrees move together. */
const sortOutline = (tasks: Task[], cmp: (a: Task, b: Task) => number): Task[] => {
  const children = new Map<number | null, Task[]>();
  for (const t of tasks) (children.get(t.parentUid) ?? children.set(t.parentUid, []).get(t.parentUid)!).push(t);
  const present = new Set(tasks.map((t) => t.uid));
  const out: Task[] = [];
  const walk = (parent: number | null) => {
    const list = children.get(parent);
    if (!list) return;
    for (const t of [...list].sort(cmp)) {
      out.push(t);
      walk(t.uid);
    }
  };
  // Roots: tasks whose parent is not in the list (e.g. filtered-out summary).
  const roots = tasks.filter((t) => t.parentUid === null || !present.has(t.parentUid));
  for (const t of roots.sort(cmp)) {
    out.push(t);
    walk(t.uid);
  }
  return out;
};

const groupValue = (doc: ProjectDocument, t: Task, g: TaskGroup, baselineIndex: number): { key: string; value: FieldValue } => {
  const def = fieldDef(g.field!);
  const raw = taskFieldValue(doc, t, g.field!, baselineIndex);
  if (raw === null || raw === undefined || raw === '') return { key: '∅', value: null };
  if (def?.kind === 'date' && typeof raw === 'string') {
    const ms = localToMs(raw);
    const day = startOfDay(ms);
    const interval = typeof g.interval === 'string' ? g.interval : 'day';
    let bucket = day;
    const d = new Date(day);
    if (interval === 'week') bucket = day - weekdayIndex(day) * DAY_MS;
    else if (interval === 'month') bucket = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1);
    else if (interval === 'quarter') bucket = Date.UTC(d.getUTCFullYear(), Math.floor(d.getUTCMonth() / 3) * 3, 1);
    else if (interval === 'year') bucket = Date.UTC(d.getUTCFullYear(), 0, 1);
    return { key: msToDate(bucket), value: msToLocal(bucket) };
  }
  if ((def?.kind === 'number' || def?.kind === 'percent' || def?.kind === 'currency') && typeof raw === 'number' && typeof g.interval === 'number' && g.interval > 0) {
    const lo = Math.floor(raw / g.interval) * g.interval;
    return { key: String(lo), value: lo };
  }
  if (def?.kind === 'duration' && typeof raw === 'object' && typeof g.interval === 'number' && g.interval > 0) {
    const lo = Math.floor(raw.minutes / g.interval) * g.interval;
    return { key: String(lo), value: { minutes: lo, unit: raw.unit } };
  }
  if (typeof raw === 'object') return { key: String(raw.minutes), value: raw };
  return { key: String(raw), value: raw };
};

/**
 * Rows of a task table for the given settings. Without grouping the outline is kept:
 * collapsed summaries hide their descendants and filtered tasks keep their summary rows when
 * `showSummaryRows` is on. With grouping, tasks are flattened under group headers.
 */
export const buildDisplayRows = (doc: ProjectDocument, settings: TableSettings, o: ViewRowsOptions = {}): DisplayRow[] => {
  const baselineIndex = o.baselineIndex ?? 0;
  const nowMs = o.nowMs ?? Date.now();
  const f = settings.filter;
  const hasFilter = f.preset !== 'all' || f.conditions.length > 0;
  const tasks = doc.tasks.filter((t) => t.outlineLevel > 0);
  const byUid = new Map(tasks.map((t) => [t.uid, t]));

  // 1. Filter (with related summary rows).
  let visible: Task[];
  if (!hasFilter) visible = tasks;
  else {
    const keep = new Set<number>();
    for (const t of tasks) {
      if (!taskMatchesFilter(doc, t, f, baselineIndex, nowMs)) continue;
      keep.add(t.uid);
      if (f.showSummaryRows) for (let p = t.parentUid; p !== null; p = byUid.get(p)?.parentUid ?? null) keep.add(p);
    }
    visible = tasks.filter((t) => keep.has(t.uid));
  }

  // 2. Group.
  if (settings.group.field) {
    const groups = new Map<string, { value: FieldValue; tasks: Task[] }>();
    for (const t of visible) {
      if (t.summary && settings.group.field !== 'summary') continue; // MS Project groups detail tasks
      const { key, value } = groupValue(doc, t, settings.group, baselineIndex);
      (groups.get(key) ?? groups.set(key, { value, tasks: [] }).get(key)!).tasks.push(t);
    }
    const def = fieldDef(settings.group.field);
    const keys = [...groups.keys()].sort((a, b) => {
      const va = comparable(groups.get(a)!.value, def?.kind ?? 'text');
      const vb = comparable(groups.get(b)!.value, def?.kind ?? 'text');
      if (va === null && vb === null) return 0;
      if (va === null) return 1;
      if (vb === null) return -1;
      const c = typeof va === 'string' && typeof vb === 'string' ? va.localeCompare(vb) : (va as number) < (vb as number) ? -1 : va === vb ? 0 : 1;
      return settings.group.descending ? -c : c;
    });
    const cmp = compareTasks(doc, settings.sort, baselineIndex);
    const rows: DisplayRow[] = [];
    for (const key of keys) {
      const g = groups.get(key)!;
      const sorted = settings.sort.keys.length ? [...g.tasks].sort(cmp) : g.tasks;
      let start: number | null = null;
      let finish: number | null = null;
      let work = 0;
      let cost = 0;
      let dur = 0;
      let done = 0;
      for (const t of g.tasks) {
        if (t.start) start = start === null ? localToMs(t.start) : Math.min(start, localToMs(t.start));
        if (t.finish) finish = finish === null ? localToMs(t.finish) : Math.max(finish, localToMs(t.finish));
        work += t.work?.minutes ?? 0;
        cost += t.cost ?? 0;
        const d = t.duration?.minutes ?? 0;
        dur += d;
        done += (d * t.percentComplete) / 100;
      }
      const groupKey = `g:${settings.group.field}:${key}`;
      const expanded = !(o.collapsedGroups?.has(groupKey) ?? false);
      rows.push({ kind: 'group', key: groupKey, label: key, value: g.value, field: settings.group.field, depth: 0, expanded, count: g.tasks.length, start: start === null ? null : msToLocal(start), finish: finish === null ? null : msToLocal(finish), workMinutes: work, cost, percentComplete: dur > 0 ? Math.round((done / dur) * 100) : 0 });
      if (expanded) for (const t of sorted) rows.push({ kind: 'task', task: t, depth: 1, key: `t:${t.uid}` });
    }
    return rows;
  }

  // 3. Sort.
  let ordered = visible;
  if (settings.sort.keys.length) {
    const cmp = compareTasks(doc, settings.sort, baselineIndex);
    ordered = settings.sort.keepOutline ? sortOutline(visible, cmp) : [...visible].sort(cmp);
  }

  // 4. Collapse (only meaningful while the outline is kept).
  const rows: DisplayRow[] = [];
  const flat = settings.sort.keys.length > 0 && !settings.sort.keepOutline;
  const collapsedAncestors = new Set<number>();
  for (const t of ordered) {
    if (!flat) {
      let hidden = false;
      for (let p = t.parentUid; p !== null; p = byUid.get(p)?.parentUid ?? null) {
        if (collapsedAncestors.has(p)) {
          hidden = true;
          break;
        }
      }
      if (hidden) continue;
      if (t.summary && !t.expanded) collapsedAncestors.add(t.uid);
    }
    rows.push({ kind: 'task', task: t, depth: flat ? 0 : t.outlineLevel - 1, key: `t:${t.uid}` });
  }
  return rows;
};
