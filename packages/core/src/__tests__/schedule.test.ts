import { describe, expect, it } from 'vitest';
import { parseProjectDocument, type ProjectDocumentInput } from '../model/document.js';
import { computeSchedule, scheduleInPlace } from '../scheduler/schedule.js';
import { msToLocal } from '../time/instant.js';

const D = 480; // minutes per day
const standard = {
  uid: 1,
  name: 'Standard',
  days: [
    ...Array.from({ length: 5 }, () => ({ type: 'working', hours: [{ from: '08:00', to: '12:00' }, { from: '13:00', to: '17:00' }] })),
    { type: 'nonWorking', hours: [] },
    { type: 'nonWorking', hours: [] },
  ],
};

const doc = (tasks: ProjectDocumentInput['tasks'], relations: ProjectDocumentInput['relations'] = [], project: ProjectDocumentInput['project'] = {}) =>
  parseProjectDocument({
    project: { startDate: '2026-01-05T08:00:00', defaultCalendarUid: 1, ...project }, // Monday
    calendars: [standard],
    tasks: [{ uid: 0, id: 0, name: 'P', outlineLevel: 0, summary: true }, ...(tasks ?? [])],
    relations,
  });

const leaf = (uid: number, name: string, days: number, extra: Record<string, unknown> = {}) => ({
  uid,
  id: uid,
  name,
  outlineLevel: 1,
  parentUid: 0,
  duration: { minutes: days * D, unit: 'd' as const },
  ...extra,
});

const dates = (d: ReturnType<typeof doc>, uid: number) => {
  const r = computeSchedule(d).byUid.get(uid)!;
  return { start: msToLocal(r.start), finish: msToLocal(r.finish), ls: msToLocal(r.lateStart), lf: msToLocal(r.lateFinish), slack: r.totalSlack / 60000 / D, critical: r.critical, free: r.freeSlack / 60000 / D };
};

describe('scheduler: dependencies', () => {
  it('FS: successor starts the next working morning', () => {
    const d = doc([leaf(1, 'A', 2), leaf(2, 'B', 1)], [{ predecessorUid: 1, successorUid: 2 }]);
    expect(dates(d, 1)).toMatchObject({ start: '2026-01-05T08:00:00', finish: '2026-01-06T17:00:00' });
    expect(dates(d, 2)).toMatchObject({ start: '2026-01-07T08:00:00', finish: '2026-01-07T17:00:00' });
  });

  it('FS with lag and lead, SS, FF and SF', () => {
    const d = doc(
      [leaf(1, 'A', 2), leaf(2, 'B', 1), leaf(3, 'C', 1), leaf(4, 'D', 2), leaf(5, 'E', 3), leaf(6, 'F', 1)],
      [
        { predecessorUid: 1, successorUid: 2, type: 'FS', lag: { minutes: 2 * D, unit: 'd' } },
        { predecessorUid: 1, successorUid: 3, type: 'FS', lag: { minutes: -D, unit: 'd' } },
        { predecessorUid: 1, successorUid: 4, type: 'SS', lag: { minutes: D, unit: 'd' } },
        { predecessorUid: 1, successorUid: 5, type: 'FF' },
        { predecessorUid: 5, successorUid: 6, type: 'SF' },
      ],
    );
    expect(dates(d, 2).start).toBe('2026-01-09T08:00:00'); // Tue 17:00 + 2d lag -> Thu 17:00 -> Fri 08:00
    expect(dates(d, 3).start).toBe('2026-01-06T08:00:00'); // one day lead: starts with A's last day
    expect(dates(d, 4).start).toBe('2026-01-06T08:00:00'); // SS+1d
    expect(dates(d, 5)).toMatchObject({ finish: '2026-01-06T17:00:00', start: '2026-01-02T08:00:00' }); // FF: 3d ending with A
    expect(dates(d, 6)).toMatchObject({ start: '2026-01-01T08:00:00', finish: '2026-01-02T08:00:00' }); // SF: F finishes exactly when E starts (MS Project keeps the bound)
  });

  it('elapsed durations and elapsed lag ignore the calendar', () => {
    const d = doc(
      [leaf(1, 'A', 1), { ...leaf(2, 'B', 0), duration: { minutes: 2 * 1440, unit: 'ed' } }],
      [{ predecessorUid: 1, successorUid: 2, type: 'FS', lag: { minutes: 1440, unit: 'ed' } }],
    );
    expect(dates(d, 2)).toMatchObject({ start: '2026-01-06T17:00:00', finish: '2026-01-08T17:00:00' });
  });

  it('milestones sit at the driving finish and have no duration', () => {
    const d = doc([leaf(1, 'A', 1), { ...leaf(2, 'M', 0), milestone: true, duration: { minutes: 0, unit: 'd' } }], [{ predecessorUid: 1, successorUid: 2 }]);
    expect(dates(d, 2)).toMatchObject({ start: '2026-01-05T17:00:00', finish: '2026-01-05T17:00:00' });
  });

  it('percent lag is a share of the predecessor duration', () => {
    const d = doc([leaf(1, 'A', 4), leaf(2, 'B', 1)], [{ predecessorUid: 1, successorUid: 2, type: 'SS', lag: { minutes: 50, unit: '%' } }]);
    expect(dates(d, 2).start).toBe('2026-01-07T08:00:00');
  });
});

describe('scheduler: constraints, summaries, critical path', () => {
  it('honours SNET, MSO, FNLT and deadline-driven slack', () => {
    const d = doc([
      leaf(1, 'A', 1, { constraintType: 'startNoEarlierThan', constraintDate: '2026-01-14T08:00:00' }),
      leaf(2, 'B', 1, { constraintType: 'mustStartOn', constraintDate: '2026-01-10T10:00:00' }), // Saturday 10:00, kept as is
      leaf(3, 'C', 2, { deadline: '2026-01-06T17:00:00' }),
      leaf(4, 'D', 5),
    ]);
    expect(dates(d, 1).start).toBe('2026-01-14T08:00:00');
    expect(dates(d, 2).start).toBe('2026-01-10T10:00:00');
    expect(dates(d, 3)).toMatchObject({ finish: '2026-01-06T17:00:00', lf: '2026-01-06T17:00:00', slack: 0, critical: true });
    expect(dates(d, 4)).toMatchObject({ finish: '2026-01-09T17:00:00', slack: 3, critical: false });
    expect(dates(d, 1)).toMatchObject({ slack: 0, critical: true }); // SNET task ends the project
  });

  it('rolls summaries up and computes slack against the project finish', () => {
    const d = doc(
      [
        { uid: 1, id: 1, name: 'S', outlineLevel: 1, parentUid: 0, summary: true },
        { ...leaf(2, 'A', 3), outlineLevel: 2, parentUid: 1 },
        { ...leaf(3, 'B', 1), outlineLevel: 2, parentUid: 1 },
        leaf(4, 'C', 2),
      ],
      [
        { predecessorUid: 2, successorUid: 3 },
        { predecessorUid: 1, successorUid: 4 },
      ],
    );
    const r = computeSchedule(d);
    expect(msToLocal(r.byUid.get(1)!.start)).toBe('2026-01-05T08:00:00');
    expect(msToLocal(r.byUid.get(1)!.finish)).toBe('2026-01-08T17:00:00');
    expect(r.byUid.get(1)!.durationMs / 60000 / D).toBe(4);
    expect(msToLocal(r.byUid.get(4)!.start)).toBe('2026-01-09T08:00:00'); // after the summary
    expect(msToLocal(r.projectFinish)).toBe('2026-01-12T17:00:00');
    expect(dates(d, 2)).toMatchObject({ slack: 0, critical: true });
    expect(dates(d, 3)).toMatchObject({ slack: 0, critical: true });
  });

  it('gives free and total slack to a parallel branch', () => {
    const d = doc([leaf(1, 'A', 5), leaf(2, 'B', 2), leaf(3, 'C', 1)], [
      { predecessorUid: 1, successorUid: 3 },
      { predecessorUid: 2, successorUid: 3 },
    ]);
    expect(dates(d, 2)).toMatchObject({ slack: 3, free: 3, critical: false, ls: '2026-01-08T08:00:00', lf: '2026-01-09T17:00:00' });
    expect(dates(d, 1)).toMatchObject({ slack: 0, critical: true });
  });

  it('ignores inactive tasks as drivers and in rollups', () => {
    const d = doc(
      [
        { uid: 1, id: 1, name: 'S', outlineLevel: 1, parentUid: 0, summary: true },
        { ...leaf(2, 'A', 10), outlineLevel: 2, parentUid: 1, active: false },
        { ...leaf(3, 'B', 1), outlineLevel: 2, parentUid: 1 },
        leaf(4, 'C', 1),
      ],
      [{ predecessorUid: 2, successorUid: 4 }],
    );
    expect(dates(d, 4).start).toBe('2026-01-05T08:00:00');
    expect(dates(d, 1).finish).toBe('2026-01-05T17:00:00');
  });

  it('keeps manual tasks where they are but lets them drive successors', () => {
    const d = doc([leaf(1, 'A', 1, { mode: 'manual', start: '2026-02-02T08:00:00', finish: '2026-02-03T17:00:00' }), leaf(2, 'B', 1)], [{ predecessorUid: 1, successorUid: 2 }]);
    expect(dates(d, 1)).toMatchObject({ start: '2026-02-02T08:00:00', finish: '2026-02-03T17:00:00' });
    expect(dates(d, 2).start).toBe('2026-02-04T08:00:00');
  });

  it('breaks dependency cycles instead of hanging', () => {
    const d = doc([leaf(1, 'A', 1), leaf(2, 'B', 1)], [
      { predecessorUid: 1, successorUid: 2 },
      { predecessorUid: 2, successorUid: 1 },
    ]);
    const r = computeSchedule(d);
    expect(r.cyclic.has(1) && r.cyclic.has(2)).toBe(true);
    expect(r.byUid.get(1)!.start).toBeDefined();
  });

  it('ALAP tasks move to their late start', () => {
    const d = doc([leaf(1, 'A', 5), leaf(2, 'B', 1, { constraintType: 'asLateAsPossible' }), leaf(3, 'C', 1)], [
      { predecessorUid: 1, successorUid: 3 },
      { predecessorUid: 2, successorUid: 3 },
    ]);
    expect(dates(d, 2)).toMatchObject({ start: '2026-01-09T08:00:00', finish: '2026-01-09T17:00:00' });
  });

  it('applies results to the document and sets the project finish', () => {
    const d = doc([leaf(1, 'A', 2), leaf(2, 'B', 1)], [{ predecessorUid: 1, successorUid: 2 }]);
    const copy = structuredClone(d);
    const changed = scheduleInPlace(copy);
    expect(changed).toBeGreaterThan(0);
    expect(copy.tasks[2]!.start).toBe('2026-01-07T08:00:00');
    expect(copy.project.finishDate).toBe('2026-01-07T17:00:00');
    expect(copy.tasks[0]!.duration).toEqual({ minutes: 3 * D, unit: 'd' });
    expect(scheduleInPlace(copy)).toBe(0); // idempotent
  });
});
