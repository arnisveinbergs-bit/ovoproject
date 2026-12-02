/**
 * Pure row builders and cell functions shared by the Task Usage / Resource Usage views and
 * by printing. The views keep the expand/collapse state and selection; everything that
 * turns the document into rows and bucket values lives here, so the print layout can
 * produce the same rows without mounting the interactive grid.
 */
import { visibleTasks, type DisplayRow } from '@ovoproject/core';
import { assignmentWork, resourceCapacity, resourceWork, taskWork, type UsageModel } from './model';
import type { UsageRow } from './UsageGrid';

export const taskKey = (uid: number) => `t:${uid}`;
export const resourceKey = (uid: number) => `r:${uid}`;
export const assignmentKey = (uid: number) => `a:${uid}`;

/** Half a minute of tolerance against floating-point drift in the day sums. */
const OVER_TOLERANCE_MIN = 0.5;

type GroupRow = Extract<DisplayRow, { kind: 'group' }>;

/** Task uids under each group header of the display rows (empty when there are no groups). */
export const groupMembersOf = (displayRows: DisplayRow[] | undefined): Map<string, number[]> => {
  const map = new Map<string, number[]>();
  if (!displayRows) return map;
  let current: string | null = null;
  for (const r of displayRows) {
    if (r.kind === 'group') {
      current = r.key;
      map.set(r.key, []);
    } else if (current) map.get(current)!.push(r.task.uid);
  }
  return map;
};

/**
 * Task Usage rows: every task of `displayRows` (or every visible task of the document) in
 * order, followed by its assignment rows unless the task is in `collapsed`.
 */
export const buildTaskUsageRows = (
  model: UsageModel,
  displayRows: DisplayRow[] | undefined,
  collapsed: ReadonlySet<number>,
): UsageRow[] => {
  const out: UsageRow[] = [];
  const source: { task: UsageModel['doc']['tasks'][number]; depth: number; group?: GroupRow }[] =
    displayRows
      ? displayRows.map((r) =>
          r.kind === 'group'
            ? { task: model.doc.tasks[0]!, depth: 0, group: r }
            : { task: r.task, depth: r.depth },
        )
      : visibleTasks(model.doc.tasks).map((task) => ({
          task,
          depth: Math.max(0, task.outlineLevel - 1),
        }));
  for (const entry of source) {
    if (entry.group) {
      const g = entry.group;
      out.push({
        key: g.key,
        kind: 'group',
        label: g.label,
        depth: 0,
        uid: -1,
        work: g.workMinutes,
        cost: g.cost,
        expandable: false,
        expanded: true,
      });
      continue;
    }
    const task = entry.task;
    if (task.blank) continue;
    const assignments = task.summary ? [] : (model.index.assignmentsByTask.get(task.uid) ?? []);
    const expandable = assignments.length > 0;
    const expanded = expandable && !collapsed.has(task.uid);
    const depth = entry.depth;
    out.push({
      key: taskKey(task.uid),
      kind: 'task',
      label: task.name,
      depth,
      uid: task.uid,
      work: task.work?.minutes ?? 0,
      cost: task.cost ?? 0,
      expandable,
      expanded,
    });
    if (!expanded) continue;
    for (const a of assignments) {
      out.push({
        key: assignmentKey(a.uid),
        kind: 'assignment',
        label: model.index.resourceByUid.get(a.resourceUid)?.name ?? '',
        depth: depth + 1,
        uid: task.uid,
        assignmentUid: a.uid,
        work: a.work?.minutes ?? 0,
        cost: a.cost ?? 0,
        units: a.units,
        expandable: false,
        expanded: false,
      });
    }
  }
  return out;
};

const assignmentOf = (model: UsageModel, row: UsageRow) =>
  row.assignmentUid !== undefined
    ? model.doc.assignments.find((x) => x.uid === row.assignmentUid)
    : undefined;

/** Work minutes of a Task Usage row in [from, to). */
export const taskUsageCellValue = (
  model: UsageModel,
  groupMembers: Map<string, number[]>,
  row: UsageRow,
  from: number,
  to: number,
): number => {
  if (row.kind === 'assignment') {
    const a = assignmentOf(model, row);
    return a ? assignmentWork(model, a, from, to) : 0;
  }
  if (row.kind === 'group') {
    let sum = 0;
    for (const uid of groupMembers.get(row.key) ?? []) sum += taskWork(model, uid, from, to);
    return sum;
  }
  return taskWork(model, row.uid, from, to);
};

/**
 * Resource Usage rows: every resource in document order, followed by its assignment rows
 * (labelled with the task name) unless the resource is in `collapsed`. With `taskUids` only
 * assignments of those tasks are listed (the table filter).
 */
export const buildResourceUsageRows = (
  model: UsageModel,
  taskUids: ReadonlySet<number> | undefined,
  collapsed: ReadonlySet<number>,
): UsageRow[] => {
  const out: UsageRow[] = [];
  for (const r of model.doc.resources) {
    const assignments = (model.index.assignmentsByResource.get(r.uid) ?? []).filter(
      (a) => !taskUids || taskUids.has(a.taskUid),
    );
    const expandable = assignments.length > 0;
    const expanded = expandable && !collapsed.has(r.uid);
    const work = r.work?.minutes ?? assignments.reduce((s, a) => s + (a.work?.minutes ?? 0), 0);
    out.push({
      key: resourceKey(r.uid),
      kind: 'resource',
      label: r.name,
      depth: 0,
      uid: r.uid,
      work,
      cost: r.cost ?? 0,
      expandable,
      expanded,
    });
    if (!expanded) continue;
    for (const a of assignments) {
      out.push({
        key: assignmentKey(a.uid),
        kind: 'assignment',
        label: model.index.taskByUid.get(a.taskUid)?.name ?? '',
        depth: 1,
        uid: r.uid,
        assignmentUid: a.uid,
        work: a.work?.minutes ?? 0,
        cost: a.cost ?? 0,
        units: a.units,
        expandable: false,
        expanded: false,
      });
    }
  }
  return out;
};

/** Work minutes of a Resource Usage row in [from, to). */
export const resourceUsageCellValue = (
  model: UsageModel,
  row: UsageRow,
  from: number,
  to: number,
): number => {
  if (row.kind === 'assignment') {
    const a = assignmentOf(model, row);
    return a ? assignmentWork(model, a, from, to) : 0;
  }
  return resourceWork(model, row.uid, from, to);
};

/** True when a work resource's row is over-allocated in [from, to). */
export const resourceUsageCellOver = (
  model: UsageModel,
  row: UsageRow,
  from: number,
  to: number,
): boolean => {
  if (row.kind !== 'resource') return false;
  const r = model.index.resourceByUid.get(row.uid);
  if (!r || r.type !== 'work') return false;
  return (
    resourceWork(model, row.uid, from, to) >
    resourceCapacity(model, row.uid, from, to) + OVER_TOLERANCE_MIN
  );
};
