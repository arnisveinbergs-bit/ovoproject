import type { ProjectDocument } from '../model/document.js';
import type { Assignment } from '../model/assignment.js';
import type { Relation } from '../model/relation.js';
import type { Resource } from '../model/resource.js';
import type { Task } from '../model/task.js';

/** Index structures shared by the scheduler passes. */
export interface TaskGraph {
  tasks: Task[];
  byUid: Map<number, Task>;
  children: Map<number, Task[]>;
  /** Leaf descendants (non-summary, non-blank) of every summary task. */
  leavesOf: Map<number, Task[]>;
  /** Incoming relations per successor uid (links whose successor is a summary are kept here too). */
  predecessorsOf: Map<number, Relation[]>;
  successorsOf: Map<number, Relation[]>;
  /** Tasks in an order where every predecessor, child and summary-successor dependency comes first. */
  order: Task[];
  /** Uids that were part of a dependency cycle; their incoming links were ignored. */
  cyclic: Set<number>;
  resourcesByUid: Map<number, Resource>;
  assignmentsByTask: Map<number, Assignment[]>;
}

const leafDescendants = (t: Task, children: Map<number, Task[]>, memo: Map<number, Task[]>): Task[] => {
  const cached = memo.get(t.uid);
  if (cached) return cached;
  const out: Task[] = [];
  for (const c of children.get(t.uid) ?? []) {
    if (c.blank) continue;
    if (c.summary) out.push(...leafDescendants(c, children, memo));
    else out.push(c);
  }
  memo.set(t.uid, out);
  return out;
};

export const buildGraph = (doc: ProjectDocument): TaskGraph => {
  const tasks = doc.tasks;
  const byUid = new Map<number, Task>();
  const children = new Map<number, Task[]>();
  for (const t of tasks) {
    byUid.set(t.uid, t);
    if (t.parentUid !== null) {
      const list = children.get(t.parentUid);
      if (list) list.push(t);
      else children.set(t.parentUid, [t]);
    }
  }
  const leavesOf = new Map<number, Task[]>();
  for (const t of tasks) if (t.summary) leafDescendants(t, children, leavesOf);

  const predecessorsOf = new Map<number, Relation[]>();
  const successorsOf = new Map<number, Relation[]>();
  for (const r of doc.relations) {
    if (!byUid.has(r.predecessorUid) || !byUid.has(r.successorUid) || r.predecessorUid === r.successorUid) continue;
    (predecessorsOf.get(r.successorUid) ?? predecessorsOf.set(r.successorUid, []).get(r.successorUid)!).push(r);
    (successorsOf.get(r.predecessorUid) ?? successorsOf.set(r.predecessorUid, []).get(r.predecessorUid)!).push(r);
  }

  // Dependency edges for the topological order: child -> parent, predecessor -> successor,
  // and predecessor -> every leaf of a summary successor (the summary bound applies to them).
  const indeg = new Map<number, number>();
  const out = new Map<number, number[]>();
  const addEdge = (a: number, b: number) => {
    if (a === b) return;
    (out.get(a) ?? out.set(a, []).get(a)!).push(b);
    indeg.set(b, (indeg.get(b) ?? 0) + 1);
  };
  for (const t of tasks) {
    indeg.set(t.uid, indeg.get(t.uid) ?? 0);
    if (t.parentUid !== null && byUid.has(t.parentUid)) addEdge(t.uid, t.parentUid);
  }
  for (const r of doc.relations) {
    const succ = byUid.get(r.successorUid);
    const pred = byUid.get(r.predecessorUid);
    if (!succ || !pred || succ === pred) continue;
    addEdge(pred.uid, succ.uid);
    if (succ.summary) for (const leaf of leavesOf.get(succ.uid) ?? []) addEdge(pred.uid, leaf.uid);
  }

  const order: Task[] = [];
  const queue: Task[] = tasks.filter((t) => (indeg.get(t.uid) ?? 0) === 0);
  const seen = new Set<number>();
  while (queue.length) {
    const t = queue.shift()!;
    if (seen.has(t.uid)) continue;
    seen.add(t.uid);
    order.push(t);
    for (const n of out.get(t.uid) ?? []) {
      const d = (indeg.get(n) ?? 1) - 1;
      indeg.set(n, d);
      if (d === 0) queue.push(byUid.get(n)!);
    }
  }
  const cyclic = new Set<number>();
  if (order.length < tasks.length) {
    for (const t of tasks) if (!seen.has(t.uid)) cyclic.add(t.uid);
    // Append the cyclic tasks (leaves first, then summaries deepest first) so that rollups
    // still see their children; their incoming links are ignored by the passes.
    const rest = tasks.filter((t) => cyclic.has(t.uid));
    rest.sort((a, b) => Number(a.summary) - Number(b.summary) || b.outlineLevel - a.outlineLevel);
    order.push(...rest);
  }
  const resourcesByUid = new Map<number, Resource>();
  for (const r of doc.resources) resourcesByUid.set(r.uid, r);
  const assignmentsByTask = new Map<number, Assignment[]>();
  for (const a of doc.assignments) {
    if (!byUid.has(a.taskUid) || !resourcesByUid.has(a.resourceUid)) continue;
    (assignmentsByTask.get(a.taskUid) ?? assignmentsByTask.set(a.taskUid, []).get(a.taskUid)!).push(a);
  }
  return { tasks, byUid, children, leavesOf, predecessorsOf, successorsOf, order, cyclic, resourcesByUid, assignmentsByTask };
};
