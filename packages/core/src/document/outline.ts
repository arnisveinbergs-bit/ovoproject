import type { ProjectDocument } from '../model/document.js';
import type { Task } from '../model/task.js';

/** Children of each task in row order, keyed by parent uid (null = top level). */
export const childrenByParent = (tasks: readonly Task[]): Map<number | null, Task[]> => {
  const map = new Map<number | null, Task[]>();
  for (const t of tasks) {
    const key = t.parentUid;
    const list = map.get(key);
    if (list) list.push(t);
    else map.set(key, [t]);
  }
  return map;
};

export const taskByUid = (doc: ProjectDocument): Map<number, Task> => {
  const map = new Map<number, Task>();
  for (const t of doc.tasks) map.set(t.uid, t);
  return map;
};

/**
 * Rows to show in a table: tasks in row order, skipping the descendants of collapsed
 * summary tasks. Row order in the document is already depth-first, so one pass is enough.
 * The project summary task (uid 0, outline level 0) is excluded unless `includeProjectSummary`.
 */
export const visibleTasks = (
  tasks: readonly Task[],
  includeProjectSummary = false,
): Task[] => {
  const out: Task[] = [];
  let hiddenBelowLevel: number | null = null;
  for (const t of tasks) {
    if (t.outlineLevel === 0 && !includeProjectSummary) continue;
    if (hiddenBelowLevel !== null) {
      if (t.outlineLevel > hiddenBelowLevel) continue;
      hiddenBelowLevel = null;
    }
    out.push(t);
    if (t.summary && !t.expanded) hiddenBelowLevel = t.outlineLevel;
  }
  return out;
};

/** All descendants (depth-first) of a task, using row order and outline levels. */
export const descendantsOf = (tasks: readonly Task[], uid: number): Task[] => {
  const start = tasks.findIndex((t) => t.uid === uid);
  if (start < 0) return [];
  const level = tasks[start]!.outlineLevel;
  const out: Task[] = [];
  for (let i = start + 1; i < tasks.length; i++) {
    const t = tasks[i]!;
    if (t.outlineLevel <= level && !t.blank) break;
    out.push(t);
  }
  return out;
};

/** Depth-first row order check: every task must follow its parent and precede its siblings' children. */
export const isRowOrderConsistent = (tasks: readonly Task[]): boolean => {
  const seen = new Set<number>();
  for (const t of tasks) {
    if (t.parentUid !== null && !seen.has(t.parentUid)) return false;
    seen.add(t.uid);
  }
  return true;
};
