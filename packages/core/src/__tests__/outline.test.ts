import { describe, expect, it } from 'vitest';
import { descendantsOf, isRowOrderConsistent, visibleTasks } from '../document/outline.js';
import { TaskSchema } from '../model/task.js';

const t = (uid: number, level: number, parentUid: number | null, extra: Partial<Parameters<typeof TaskSchema.parse>[0]> = {}) =>
  TaskSchema.parse({ uid, id: uid, name: `T${uid}`, outlineLevel: level, parentUid, ...extra });

const tasks = [
  t(0, 0, null, { summary: true }),
  t(1, 1, 0, { summary: true }),
  t(2, 2, 1),
  t(3, 2, 1, { summary: true, expanded: false }),
  t(4, 3, 3),
  t(5, 3, 3),
  t(6, 1, 0),
];

describe('outline', () => {
  it('hides the children of collapsed summaries and the project summary row', () => {
    expect(visibleTasks(tasks).map((x) => x.uid)).toEqual([1, 2, 3, 6]);
    expect(visibleTasks(tasks, true).map((x) => x.uid)).toEqual([0, 1, 2, 3, 6]);
  });

  it('lists descendants by row order', () => {
    expect(descendantsOf(tasks, 1).map((x) => x.uid)).toEqual([2, 3, 4, 5]);
    expect(descendantsOf(tasks, 3).map((x) => x.uid)).toEqual([4, 5]);
    expect(descendantsOf(tasks, 6)).toEqual([]);
  });

  it('checks that parents precede their children', () => {
    expect(isRowOrderConsistent(tasks)).toBe(true);
    expect(isRowOrderConsistent([tasks[2]!, tasks[1]!])).toBe(false);
  });
});
