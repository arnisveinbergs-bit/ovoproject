import { describe, expect, it } from 'vitest';
import { formatPredecessors, parsePredecessors, wouldCreateCycle } from '../document/links.js';
import { DocumentSession } from '../document/session.js';
import { addRelation, appendTaskAfter, indent, insertTask, outdent, removeTasks, setDuration, setFinish, setPercentComplete, setPredecessorsFromText, setStart, moveDown } from '../document/task-edits.js';
import { parseProjectDocument } from '../model/document.js';
import { scheduleInPlace } from '../scheduler/schedule.js';

const D = 480;
const standard = {
  uid: 1,
  name: 'Standard',
  days: [
    ...Array.from({ length: 5 }, () => ({ type: 'working', hours: [{ from: '08:00', to: '12:00' }, { from: '13:00', to: '17:00' }] })),
    { type: 'nonWorking', hours: [] },
    { type: 'nonWorking', hours: [] },
  ],
};
const base = () =>
  parseProjectDocument({
    project: { startDate: '2026-01-05T08:00:00', defaultCalendarUid: 1 },
    calendars: [standard],
    tasks: [
      { uid: 0, id: 0, name: 'P', outlineLevel: 0, summary: true },
      { uid: 1, id: 1, name: 'A', outlineLevel: 1, parentUid: 0, duration: { minutes: 2 * D, unit: 'd' } },
      { uid: 2, id: 2, name: 'B', outlineLevel: 1, parentUid: 0, duration: { minutes: D, unit: 'd' } },
      { uid: 3, id: 3, name: 'C', outlineLevel: 1, parentUid: 0, duration: { minutes: D, unit: 'd' } },
    ],
    relations: [{ predecessorUid: 1, successorUid: 2 }],
  });

describe('task edits with rescheduling', () => {
  it('changes duration and reschedules successors', () => {
    const s = new DocumentSession(base());
    s.update('init', (d) => void setDuration(1, { minutes: 3 * D, unit: 'd' })(d));
    expect(s.doc.tasks[1]!.finish).toBe('2026-01-07T17:00:00');
    expect(s.doc.tasks[2]!.start).toBe('2026-01-08T08:00:00');
    s.undo();
    expect(s.doc.tasks[1]!.duration!.minutes).toBe(2 * D);
  });

  it('setting a start creates SNET; setting a finish changes the duration and creates FNET', () => {
    const s = new DocumentSession(base());
    s.update('start', setStart(3, '2026-01-12T08:00:00'));
    expect(s.doc.tasks[3]).toMatchObject({ constraintType: 'startNoEarlierThan', constraintDate: '2026-01-12T08:00:00', start: '2026-01-12T08:00:00' });
    s.update('finish', setFinish(3, '2026-01-14T17:00:00'));
    expect(s.doc.tasks[3]).toMatchObject({ constraintType: 'finishNoEarlierThan', finish: '2026-01-14T17:00:00' });
    expect(s.doc.tasks[3]!.duration!.minutes).toBe(3 * D);
  });

  it('percent complete sets actual dates', () => {
    const d = base();
    scheduleInPlace(d);
    const s = new DocumentSession(d);
    s.update('pct', setPercentComplete(1, 100));
    expect(s.doc.tasks[1]).toMatchObject({ actualStart: '2026-01-05T08:00:00', actualFinish: '2026-01-06T17:00:00' });
  });

  it('parses and formats predecessor text and refuses cycles', () => {
    const d = base();
    const idToUid = (id: number) => d.tasks.find((t) => t.id === id)?.uid;
    const parsed = parsePredecessors('1; 2SS+2d, 3FF-1 w', idToUid, { settings: d.project });
    expect(parsed.errors).toEqual([]);
    expect(parsed.relations).toEqual([
      { predecessorUid: 1, type: 'FS', lag: { minutes: 0, unit: 'd' } },
      { predecessorUid: 2, type: 'SS', lag: { minutes: 2 * D, unit: 'd' } },
      { predecessorUid: 3, type: 'FF', lag: { minutes: -2400, unit: 'w' } },
    ]);
    expect(parsePredecessors('9;x', idToUid).errors).toEqual(['9', 'x']);
    expect(wouldCreateCycle(d, 2, 1)).toBe(true);
    expect(wouldCreateCycle(d, 2, 3)).toBe(false);
    expect(wouldCreateCycle(d, 0, 1)).toBe(true); // parent-child

    const s = new DocumentSession(d);
    let errors: string[] = [];
    s.update('preds', (draft) => {
      errors = setPredecessorsFromText(3, '2FS+1d;1', {})(draft);
    });
    expect(errors).toEqual([]);
    expect(s.doc.tasks[3]!.start).toBe('2026-01-09T08:00:00');
    expect(formatPredecessors(s.doc, 3, { number: String, unit: (u) => u })).toBe('2FS+1 d;1');
    s.update('cycle', (draft) => {
      errors = setPredecessorsFromText(1, '3', {})(draft);
    });
    expect(errors).toEqual(['3']);
  });

  it('inserts, indents, outdents, moves and deletes keeping numbering consistent', () => {
    const s = new DocumentSession(base());
    let uid = 0;
    s.update('insert', (d) => {
      uid = insertTask(2, { name: 'New' })(d);
    });
    expect(s.doc.tasks.map((t) => t.name)).toEqual(['P', 'A', 'New', 'B', 'C']);
    expect(s.doc.tasks.map((t) => t.id)).toEqual([0, 1, 2, 3, 4]);
    expect(s.doc.tasks[2]!.start).toBe('2026-01-05T08:00:00');
    expect(s.doc.tasks[2]!.estimated).toBe(true);

    s.update('indent', indent([uid, 2]));
    expect(s.doc.tasks[1]!.summary).toBe(true);
    expect(s.doc.tasks[2]).toMatchObject({ parentUid: 1, outlineLevel: 2, wbs: '1.1' });
    expect(s.doc.tasks[3]).toMatchObject({ parentUid: 1, outlineLevel: 2, wbs: '1.2' });
    expect(s.doc.relations).toEqual([]); // the A -> B link became summary -> child and was dropped
    expect(s.doc.tasks[1]!.finish).toBe('2026-01-05T17:00:00'); // summary A rolls up New (1d) and B (1d)
    expect(s.doc.tasks[4]!.wbs).toBe('2');

    s.update('outdent', outdent([uid]));
    // New leaves A and takes the following sibling B with it as a child.
    expect(s.doc.tasks[2]).toMatchObject({ name: 'New', outlineLevel: 1, summary: true });
    expect(s.doc.tasks[3]).toMatchObject({ name: 'B', parentUid: uid, outlineLevel: 2 });
    expect(s.doc.tasks[1]!.summary).toBe(false);

    s.update('move', moveDown(1));
    expect(s.doc.tasks.map((t) => t.name)).toEqual(['P', 'New', 'B', 'A', 'C']);

    s.update('delete', removeTasks([uid]));
    expect(s.doc.tasks.map((t) => t.name)).toEqual(['P', 'A', 'C']);
    s.undo();
    expect(s.doc.tasks.map((t) => t.name)).toEqual(['P', 'New', 'B', 'A', 'C']);
  });

  it('adds links through addRelation and appends tasks after a subtree', () => {
    const s = new DocumentSession(base());
    s.update('link', addRelation(2, 3, 'SS', { minutes: D, unit: 'd' }));
    expect(s.doc.tasks[3]!.start).toBe('2026-01-08T08:00:00');
    expect(() => s.update('bad', addRelation(3, 1))).toThrow('cycle');
    s.update('append', (d) => void appendTaskAfter(1, { name: 'After A' })(d));
    expect(s.doc.tasks.map((t) => t.name)).toEqual(['P', 'A', 'After A', 'B', 'C']);
  });
});
