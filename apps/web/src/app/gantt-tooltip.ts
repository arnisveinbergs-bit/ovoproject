/**
 * Extra lines of the Gantt bar tooltip that explain the scheduling: why a task is critical
 * (its total slack), its free slack, a date constraint, a deadline and the predecessors
 * whose links are on the critical path ("what drives it"). Pure; the strings are built here
 * so the chart only has to print them.
 */
import type { ProjectDocument, Task } from '@ovoproject/core';
import { fmtDate, fmtDuration, type Locale } from '@ovoproject/shared';

export type Translate = (key: string, options?: Record<string, unknown>) => string;

const ZERO = { minutes: 0, unit: 'd' as const };

/** Predecessor row IDs per task whose link is critical (both ends critical), in relation order. */
export const criticalPredecessorIds = (doc: ProjectDocument): Map<number, number[]> => {
  const byUid = new Map(doc.tasks.map((x) => [x.uid, x]));
  const out = new Map<number, number[]>();
  for (const r of doc.relations) {
    const from = byUid.get(r.predecessorUid);
    const to = byUid.get(r.successorUid);
    if (!from?.critical || !to?.critical) continue;
    const list = out.get(r.successorUid);
    if (list) list.push(from.id);
    else out.set(r.successorUid, [from.id]);
  }
  return out;
};

export const ganttTooltipLines = (
  task: Task,
  doc: ProjectDocument,
  locale: Locale,
  t: Translate,
  criticalPreds: readonly number[] = [],
): string[] => {
  if (task.blank) return [];
  const lines: string[] = [];
  const total = fmtDuration(task.totalSlack ?? ZERO, locale, doc.project);
  const free = fmtDuration(task.freeSlack ?? ZERO, locale, doc.project);
  if (task.critical) lines.push(t('gantt.tip.critical', { slack: total }));
  else if (!task.summary) lines.push(t('gantt.tip.slack', { total, free }));
  if (task.constraintType !== 'asSoonAsPossible' && task.constraintType !== 'asLateAsPossible') {
    lines.push(
      t('gantt.tip.constraint', {
        type: t(`tasks:constraint.${task.constraintType}`),
        date: task.constraintDate ? fmtDate(task.constraintDate, locale) : '',
      }).trim(),
    );
  } else if (task.constraintType === 'asLateAsPossible')
    lines.push(
      t('gantt.tip.constraint', { type: t('tasks:constraint.asLateAsPossible'), date: '' }).trim(),
    );
  if (task.deadline) lines.push(t('gantt.tip.deadline', { date: fmtDate(task.deadline, locale) }));
  if (task.critical && criticalPreds.length)
    lines.push(t('gantt.tip.drivers', { ids: criticalPreds.join(', ') }));
  return lines;
};
