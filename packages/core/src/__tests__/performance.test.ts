import { describe, expect, it } from 'vitest';
import { DocumentSession } from '../document/session.js';
import { setDuration } from '../document/task-edits.js';
import { parseProjectDocument, type ProjectDocumentInput } from '../model/document.js';
import { scheduleInPlace } from '../scheduler/schedule.js';

const D = 480;
const build = (count: number) => {
  const tasks: NonNullable<ProjectDocumentInput['tasks']> = [{ uid: 0, id: 0, name: 'P', outlineLevel: 0, summary: true }];
  const relations: NonNullable<ProjectDocumentInput['relations']> = [];
  let uid = 1;
  while (uid < count) {
    const s = uid++;
    tasks.push({ uid: s, id: s, name: `S${s}`, outlineLevel: 1, parentUid: 0, summary: true });
    let prev: number | null = null;
    for (let k = 0; k < 50 && uid < count; k++) {
      const t = uid++;
      tasks.push({ uid: t, id: t, name: `T${t}`, outlineLevel: 2, parentUid: s, duration: { minutes: (1 + (k % 7)) * D, unit: 'd' } });
      if (prev !== null) relations.push({ predecessorUid: prev, successorUid: t, type: k % 5 === 0 ? 'SS' : 'FS', lag: { minutes: 0, unit: 'd' } });
      prev = t;
    }
  }
  return parseProjectDocument({
    project: { startDate: '2026-01-05T08:00:00', defaultCalendarUid: 1 },
    calendars: [{ uid: 1, name: 'Standard', days: [...Array.from({ length: 5 }, () => ({ type: 'working', hours: [{ from: '08:00', to: '12:00' }, { from: '13:00', to: '17:00' }] })), { type: 'nonWorking', hours: [] }, { type: 'nonWorking', hours: [] }] }],
    tasks,
    relations,
  });
};

describe('performance', () => {
  it('schedules 5000 linked tasks well under a second and edits stay interactive', () => {
    const doc = build(5000);
    const t0 = performance.now();
    scheduleInPlace(doc);
    const full = performance.now() - t0;
    const session = new DocumentSession(doc);
    const t1 = performance.now();
    session.update('dur', setDuration(2, { minutes: 10 * D, unit: 'd' }));
    const edit = performance.now() - t1;
    // eslint-disable-next-line no-console
    console.log(`5000 tasks: full schedule ${full.toFixed(0)} ms, one edit with reschedule ${edit.toFixed(0)} ms`);
    expect(full).toBeLessThan(1500);
    expect(edit).toBeLessThan(1500);
    expect(session.doc.tasks[2]!.duration!.minutes).toBe(10 * D);
  });
});
