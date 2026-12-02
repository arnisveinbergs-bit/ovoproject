import type { Task } from '@ovoproject/core';

/** The tasks the Timeline shows: the pinned ones, else the level-1 tasks and milestones. */
export const timelineTasksOf = (tasks: readonly Task[], pinnedUids: readonly number[]): Task[] => {
  const pinned = new Set(pinnedUids);
  const picked = tasks.filter((x) => pinned.has(x.uid));
  return picked.length ? picked : tasks.filter((x) => x.outlineLevel === 1 || x.milestone);
};
