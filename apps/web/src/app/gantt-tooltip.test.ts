// @vitest-environment node
import { parseProjectDocument, scheduleInPlace } from '@ovoproject/core';
import { describe, expect, it } from 'vitest';
import { criticalPredecessorIds, ganttTooltipLines } from './gantt-tooltip';

const D = 480;
const t = (key: string, o: Record<string, unknown> = {}) =>
  `${key.replace(/^.*\./, '')}(${Object.values(o).join('|')})`;

describe('ganttTooltipLines', () => {
  const doc = parseProjectDocument({
    project: { startDate: '2026-01-05T08:00:00' },
    tasks: [
      { uid: 0, id: 0, name: 'P', outlineLevel: 0, summary: true },
      {
        uid: 1,
        id: 1,
        name: 'A',
        outlineLevel: 1,
        parentUid: 0,
        duration: { minutes: 2 * D, unit: 'd' },
      },
      {
        uid: 2,
        id: 2,
        name: 'B',
        outlineLevel: 1,
        parentUid: 0,
        duration: { minutes: 3 * D, unit: 'd' },
        deadline: '2026-01-30T17:00:00',
      },
      {
        uid: 3,
        id: 3,
        name: 'C',
        outlineLevel: 1,
        parentUid: 0,
        duration: { minutes: D, unit: 'd' },
        constraintType: 'startNoEarlierThan',
        constraintDate: '2026-01-06T08:00:00',
      },
    ],
    relations: [{ predecessorUid: 1, successorUid: 2 }],
  });
  scheduleInPlace(doc);
  const a = doc.tasks[1]!;
  const b = doc.tasks[2]!;
  const c = doc.tasks[3]!;

  it('explains critical tasks with their slack and drivers', () => {
    expect(a.critical && b.critical).toBe(true);
    const preds = criticalPredecessorIds(doc);
    expect(preds.get(2)).toEqual([1]);
    expect(ganttTooltipLines(b, doc, 'en', t, preds.get(2))).toEqual([
      'critical(0 d)',
      'deadline(30/01/2026)',
      'drivers(1)',
    ]);
    expect(ganttTooltipLines(a, doc, 'en', t, preds.get(1))).toEqual(['critical(0 d)']);
  });

  it('shows slack and the constraint of non-critical tasks', () => {
    expect(c.critical).toBe(false);
    const lines = ganttTooltipLines(c, doc, 'en', t);
    expect(lines[0]).toMatch(/^slack\(\d+ d\|\d+ d\)$/);
    expect(lines[1]).toBe('constraint(startNoEarlierThan()|06/01/2026)');
    // The project summary is critical too; summaries get the critical line but never the slack line.
    expect(ganttTooltipLines(doc.tasks[0]!, doc, 'en', t)).toEqual(['critical(0 d)']);
  });
});
