/**
 * Pure layout for the Network Diagram (PERT chart). Each task becomes a node in a grid:
 * the column is the longest predecessor chain leading to the task, the row is the task's
 * position within that column in outline order. Links are orthogonal polylines from the
 * right edge of the predecessor to the left edge of the successor.
 *
 * Links that touch a summary task "pass through" it: a link into a summary also constrains
 * every task inside the summary, and a link out of a summary leaves from every task inside
 * it. A summary itself sits in the column of its first child (MS Project puts the summary
 * box next to the first task it contains); a childless summary is placed like any task.
 */
import type { Relation, Task } from '@ovoproject/core';

export const NODE_W = 180;
export const NODE_H = 72;
export const GAP_X = 60;
export const GAP_Y = 24;
/** Column pitch and row pitch (node plus gap). */
export const COL_PITCH = NODE_W + GAP_X;
export const ROW_PITCH = NODE_H + GAP_Y;

export interface NetworkNode {
  uid: number;
  col: number;
  row: number;
  /** Top-left corner in layout pixels. */
  x: number;
  y: number;
}

export interface NetworkPoint {
  x: number;
  y: number;
}

export interface NetworkEdge {
  fromUid: number;
  toUid: number;
  type: Relation['type'];
  points: NetworkPoint[];
  /** Bounding box of the polyline, for culling. */
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export interface NetworkLayout {
  nodes: NetworkNode[];
  nodeByUid: Map<number, NetworkNode>;
  /** Nodes of each column ordered by row; column index = array index. */
  columns: NetworkNode[][];
  edges: NetworkEdge[];
  /** Total size in layout pixels (zoom 1). */
  width: number;
  height: number;
}

const EMPTY: NetworkLayout = { nodes: [], nodeByUid: new Map(), columns: [], edges: [], width: 0, height: 0 };

/** Direct children of each summary, in outline order. */
const childrenOf = (tasks: readonly Task[]): Map<number, number[]> => {
  const out = new Map<number, number[]>();
  for (const t of tasks) {
    if (t.parentUid == null) continue;
    const list = out.get(t.parentUid);
    if (list) list.push(t.uid);
    else out.set(t.parentUid, [t.uid]);
  }
  return out;
};

/** All descendants of `uid` (depth first), or `[uid]` itself when it has none. */
const leavesOf = (uid: number, children: Map<number, number[]>, into: number[] = []): number[] => {
  const kids = children.get(uid);
  if (!kids || kids.length === 0) {
    into.push(uid);
    return into;
  }
  for (const k of kids) leavesOf(k, children, into);
  return into;
};

/** Orthogonal route between two placed nodes. */
const routeEdge = (from: NetworkNode, to: NetworkNode): NetworkPoint[] => {
  const sx = from.x + NODE_W;
  const sy = from.y + NODE_H / 2;
  const ex = to.x;
  const ey = to.y + NODE_H / 2;
  if (ex >= sx + GAP_X / 2) {
    // Normal case: successor is to the right; turn in the middle of the gap.
    const mx = sx + GAP_X / 2;
    return sy === ey ? [{ x: sx, y: sy }, { x: ex, y: ey }] : [{ x: sx, y: sy }, { x: mx, y: sy }, { x: mx, y: ey }, { x: ex, y: ey }];
  }
  // Successor is in the same column or to the left: run along the row gap below the predecessor.
  const mx1 = sx + GAP_X / 2;
  const my = Math.max(from.y, to.y) + NODE_H + GAP_Y / 2;
  const mx2 = ex - GAP_X / 2;
  return [{ x: sx, y: sy }, { x: mx1, y: sy }, { x: mx1, y: my }, { x: mx2, y: my }, { x: mx2, y: ey }, { x: ex, y: ey }];
};

/**
 * Lays out `tasks` (outline order, blanks already removed) and `relations`. Relations that
 * point at unknown tasks are ignored; cycles are broken by ignoring the closing link.
 */
export const layoutNetwork = (tasks: readonly Task[], relations: readonly Relation[]): NetworkLayout => {
  const visible = tasks.filter((t) => !t.blank);
  if (visible.length === 0) return EMPTY;
  const index = new Map<number, number>();
  visible.forEach((t, i) => index.set(t.uid, i));
  const children = childrenOf(visible);

  // Predecessor lists per task index, with summary links expanded to their leaves.
  const preds: number[][] = visible.map(() => []);
  const addEdge = (from: number, to: number) => {
    const fi = index.get(from);
    const ti = index.get(to);
    if (fi == null || ti == null || fi === ti) return;
    const list = preds[ti]!;
    if (!list.includes(fi)) list.push(fi);
  };
  for (const r of relations) {
    if (!index.has(r.predecessorUid) || !index.has(r.successorUid)) continue;
    addEdge(r.predecessorUid, r.successorUid);
    const froms = children.has(r.predecessorUid) ? leavesOf(r.predecessorUid, children) : [r.predecessorUid];
    const tos = children.has(r.successorUid) ? leavesOf(r.successorUid, children) : [r.successorUid];
    for (const f of froms) for (const t of tos) addEdge(f, t);
  }

  // Longest path from any source, iterative DFS with cycle breaking.
  const col = new Int32Array(visible.length).fill(-1);
  const state = new Uint8Array(visible.length); // 0 = new, 1 = on stack, 2 = done
  for (let root = 0; root < visible.length; root++) {
    if (state[root] === 2) continue;
    const stack: [number, number][] = [[root, 0]];
    state[root] = 1;
    while (stack.length) {
      const top = stack[stack.length - 1]!;
      const [n, k] = top;
      const list = preds[n]!;
      if (k < list.length) {
        top[1] = k + 1;
        const p = list[k]!;
        if (state[p] === 0) {
          state[p] = 1;
          stack.push([p, 0]);
        }
        // state 1 (on stack) is a cycle: skip; state 2 already resolved.
        continue;
      }
      let best = -1;
      for (const p of list) if (state[p] === 2) best = Math.max(best, col[p]!);
      col[n] = best + 1;
      state[n] = 2;
      stack.pop();
    }
  }

  // Summaries take the column of their first child (children are resolved deepest-first
  // by walking the outline backwards, so nested summaries settle before their parents).
  for (let i = visible.length - 1; i >= 0; i--) {
    const kids = children.get(visible[i]!.uid);
    if (!kids || kids.length === 0) continue;
    const first = index.get(kids[0]!);
    if (first != null) col[i] = col[first]!;
  }

  // Rows: order of appearance within each column.
  const columns: NetworkNode[][] = [];
  const nodes: NetworkNode[] = [];
  const nodeByUid = new Map<number, NetworkNode>();
  visible.forEach((t, i) => {
    const c = col[i]!;
    let column = columns[c];
    if (!column) {
      column = [];
      columns[c] = column;
    }
    const node: NetworkNode = { uid: t.uid, col: c, row: column.length, x: c * COL_PITCH, y: column.length * ROW_PITCH };
    column.push(node);
    nodes.push(node);
    nodeByUid.set(t.uid, node);
  });
  for (let c = 0; c < columns.length; c++) if (!columns[c]) columns[c] = [];

  const edges: NetworkEdge[] = [];
  for (const r of relations) {
    const from = nodeByUid.get(r.predecessorUid);
    const to = nodeByUid.get(r.successorUid);
    if (!from || !to || from === to) continue;
    const points = routeEdge(from, to);
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const p of points) {
      if (p.x < minX) minX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.x > maxX) maxX = p.x;
      if (p.y > maxY) maxY = p.y;
    }
    edges.push({ fromUid: r.predecessorUid, toUid: r.successorUid, type: r.type, points, minX, minY, maxX, maxY });
  }

  const rows = columns.reduce((m, c) => Math.max(m, c.length), 0);
  return {
    nodes,
    nodeByUid,
    columns,
    edges,
    width: columns.length * COL_PITCH - GAP_X,
    height: rows * ROW_PITCH - GAP_Y,
  };
};

/** Node whose box contains the layout point, or null. */
export const nodeAt = (layout: NetworkLayout, x: number, y: number): NetworkNode | null => {
  if (x < 0 || y < 0) return null;
  const c = Math.floor(x / COL_PITCH);
  const r = Math.floor(y / ROW_PITCH);
  if (x - c * COL_PITCH > NODE_W || y - r * ROW_PITCH > NODE_H) return null;
  return layout.columns[c]?.[r] ?? null;
};
