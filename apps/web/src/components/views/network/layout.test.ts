import { TaskSchema, type Relation, type Task } from '@ovoproject/core';
import { describe, expect, it } from 'vitest';
import { COL_PITCH, NODE_W, ROW_PITCH, layoutNetwork, nodeAt } from './layout';

const task = (uid: number, over: Partial<Task> = {}): Task =>
  TaskSchema.parse({ uid, id: uid, outlineLevel: 1, name: `T${uid}`, start: '2026-01-05T08:00:00', finish: '2026-01-09T17:00:00', ...over });

const fs = (predecessorUid: number, successorUid: number): Relation => ({ predecessorUid, successorUid, type: 'FS', lag: { minutes: 0, unit: 'd' } });

describe('layoutNetwork', () => {
  it('places a chain A -> B -> C in columns 0, 1, 2', () => {
    const tasks = [task(1), task(2), task(3)];
    const l = layoutNetwork(tasks, [fs(1, 2), fs(2, 3)]);
    expect(l.nodes.map((n) => n.col)).toEqual([0, 1, 2]);
    expect(l.nodes.map((n) => n.row)).toEqual([0, 0, 0]);
    expect(l.nodeByUid.get(3)!.x).toBe(2 * COL_PITCH);
    expect(l.edges).toHaveLength(2);
    expect(l.edges[0]!.points[0]).toEqual({ x: NODE_W, y: 36 });
    expect(l.width).toBe(3 * COL_PITCH - 60);
  });

  it('puts parallel tasks in the same column on separate rows', () => {
    const tasks = [task(1), task(2), task(3), task(4)];
    const l = layoutNetwork(tasks, [fs(1, 2), fs(1, 3), fs(2, 4), fs(3, 4)]);
    expect(l.nodeByUid.get(2)!.col).toBe(1);
    expect(l.nodeByUid.get(3)!.col).toBe(1);
    expect(l.nodeByUid.get(2)!.row).toBe(0);
    expect(l.nodeByUid.get(3)!.row).toBe(1);
    expect(l.nodeByUid.get(3)!.y).toBe(ROW_PITCH);
    expect(l.nodeByUid.get(4)!.col).toBe(2);
    expect(l.columns[1]!.map((n) => n.uid)).toEqual([2, 3]);
  });

  it('gives a summary the column of its first child and links through it', () => {
    const tasks = [
      task(1),
      task(10, { summary: true, outlineLevel: 1 }),
      task(11, { outlineLevel: 2, parentUid: 10 }),
      task(12, { outlineLevel: 2, parentUid: 10 }),
      task(2),
    ];
    // 1 -> summary 10 (so its children start after 1); 11 -> 12 inside; summary 10 -> 2.
    const l = layoutNetwork(tasks, [fs(1, 10), fs(11, 12), fs(10, 2)]);
    expect(l.nodeByUid.get(1)!.col).toBe(0);
    expect(l.nodeByUid.get(11)!.col).toBe(1);
    expect(l.nodeByUid.get(12)!.col).toBe(2);
    expect(l.nodeByUid.get(10)!.col).toBe(1); // first child's column
    expect(l.nodeByUid.get(2)!.col).toBe(3); // after every task inside the summary
  });

  it('survives cycles and unknown links, and hit-tests nodes', () => {
    const cyclic = layoutNetwork([task(1), task(2)], [fs(1, 2), fs(2, 1), fs(5, 1)]);
    expect(cyclic.nodes).toHaveLength(2);
    expect(cyclic.edges).toHaveLength(2);
    expect(new Set(cyclic.nodes.map((n) => n.col))).toEqual(new Set([0, 1]));
    const l = layoutNetwork([task(1), task(2)], [fs(1, 2)]);
    expect(nodeAt(l, 10, 10)!.uid).toBe(1);
    expect(nodeAt(l, COL_PITCH + 10, 10)!.uid).toBe(2);
    expect(nodeAt(l, NODE_W + 10, 10)).toBeNull();
  });
});
