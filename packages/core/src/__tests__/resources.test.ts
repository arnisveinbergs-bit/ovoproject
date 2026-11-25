import { describe, expect, it } from 'vitest';
import { addCalendar, setCalendarDay, setProjectCalendar, upsertCalendarException } from '../document/calendars.js';
import { assignResource, formatResourceNames, parseResourceNames, setAssignmentUnits, setResourceNamesFromText, setTaskWork, unassignResource, updateResource } from '../document/resources.js';
import { DocumentSession } from '../document/session.js';
import { setDuration } from '../document/task-edits.js';
import { parseProjectDocument } from '../model/document.js';
import { computeSchedule, scheduleInPlace } from '../scheduler/schedule.js';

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
const base = () => {
  const d = parseProjectDocument({
    project: { startDate: '2026-01-05T08:00:00', defaultCalendarUid: 1 },
    calendars: [standard],
    tasks: [
      { uid: 0, id: 0, name: 'P', outlineLevel: 0, summary: true },
      { uid: 1, id: 1, name: 'A', outlineLevel: 1, parentUid: 0, duration: { minutes: 4 * D, unit: 'd' }, type: 'fixedUnits', effortDriven: true },
      { uid: 2, id: 2, name: 'B', outlineLevel: 1, parentUid: 0, duration: { minutes: 2 * D, unit: 'd' }, type: 'fixedDuration', fixedCost: 100 },
    ],
    resources: [
      { uid: 1, id: 1, name: 'Anna', type: 'work', costRateTables: [[{ standardRate: 50, standardRateUnit: 'h' }]] },
      { uid: 2, id: 2, name: 'Bob', type: 'work', maxUnits: 100 },
      { uid: 3, id: 3, name: 'Steel', type: 'material', materialLabel: 'kg', costRateTables: [[{ standardRate: 2 }]] },
    ],
  });
  scheduleInPlace(d);
  return d;
};

describe('work and cost', () => {
  it('derives work and cost from duration, units and rates', () => {
    const s = new DocumentSession(base());
    s.update('assign', (d) => void assignResource(1, 1, 100)(d));
    s.update('assign', (d) => void assignResource(1, 3, 10)(d));
    const a = s.doc.tasks[1]!;
    expect(a.work!.minutes).toBe(4 * D); // 32 h
    expect(a.cost).toBe(32 * 50 + 10 * 2); // 1600 + 20
    expect(s.doc.resources[0]!.work!.minutes).toBe(4 * D);
    expect(s.doc.resources[0]!.cost).toBe(1600);
    s.update('cost', (d) => void assignResource(2, 1, 50)(d));
    expect(s.doc.tasks[2]!.work!.minutes).toBe(D); // 2 days at 50 % = 8 h
    expect(s.doc.tasks[2]!.cost).toBe(8 * 50 + 100); // plus fixed cost
    expect(s.doc.tasks[0]!.cost).toBe(1620 + 500);
  });

  it('effort-driven fixed-units tasks get shorter when a second person is added', () => {
    const s = new DocumentSession(base());
    s.update('assign', (d) => void assignResource(1, 1)(d));
    s.update('assign', (d) => void assignResource(1, 2)(d));
    expect(s.doc.tasks[1]!.duration!.minutes).toBe(2 * D);
    expect(s.doc.tasks[1]!.finish).toBe('2026-01-06T17:00:00');
    s.update('unassign', unassignResource(1, 2));
    expect(s.doc.tasks[1]!.duration!.minutes).toBe(4 * D);
    s.update('units', (d) => {
      const a = d.assignments.find((x) => x.taskUid === 1 && x.resourceUid === 1)!;
      setAssignmentUnits(a.uid, 50)(d);
    });
    expect(s.doc.tasks[1]!.duration!.minutes).toBe(8 * D); // half the units, twice the duration, same work
    expect(s.doc.tasks[1]!.work!.minutes).toBe(4 * D);
  });

  it('setTaskWork changes duration for fixed units and units for fixed duration', () => {
    const s = new DocumentSession(base());
    s.update('assign', (d) => void assignResource(1, 1)(d));
    s.update('work', setTaskWork(1, 8 * D));
    expect(s.doc.tasks[1]!.duration!.minutes).toBe(8 * D);
    s.update('assign', (d) => void assignResource(2, 2)(d));
    s.update('work', setTaskWork(2, D));
    expect(s.doc.assignments.find((a) => a.taskUid === 2)!.units).toBe(50);
  });

  it('schedules on the resource calendar and flags over-allocation', () => {
    const s = new DocumentSession(base());
    let calUid = 0;
    s.update('cal', (d) => {
      calUid = addCalendar('Bob cal', 1)(d);
      d.calendars.find((c) => c.uid === calUid)!.resourceUid = 2;
      d.resources[1]!.calendarUid = calUid;
      upsertCalendarException(calUid, null, { name: 'Off', from: '2026-01-06', to: '2026-01-07', working: false, hours: [], recurrence: null })(d);
    });
    s.update('assign', (d) => void assignResource(1, 2)(d)); // 4 days, Bob off Tue-Wed: Mon, Thu, Fri, Mon
    expect(s.doc.tasks[1]!.finish).toBe('2026-01-12T17:00:00');
    s.update('assign', (d) => void assignResource(2, 2)(d)); // B also needs Bob on Mon/Thu
    expect(s.doc.resources[1]!.overallocated).toBe(true);
    expect(s.doc.tasks[1]!.overallocated).toBe(true);
    s.update('units', setDuration(2, { minutes: D, unit: 'd' }));
    expect(s.doc.resources[1]!.overallocated).toBe(true); // Monday still double booked
  });

  it('parses and formats resource names and creates missing resources', () => {
    const d = base();
    const parsed = parseResourceNames('Anna[50%]; Steel[10]; Carl', d.resources);
    expect(parsed.entries).toEqual([
      { name: 'Anna', units: 50, resourceUid: 1 },
      { name: 'Steel', units: 10, resourceUid: 3 },
      { name: 'Carl', units: 100, resourceUid: null },
    ]);
    const s = new DocumentSession(d);
    s.update('names', (draft) => void setResourceNamesFromText(1, 'Anna[50%]; Steel[10]; Carl')(draft));
    expect(s.doc.resources.map((r) => r.name)).toEqual(['Anna', 'Bob', 'Steel', 'Carl']);
    expect(s.doc.calendars.some((c) => c.name === 'Carl' && c.resourceUid === 4)).toBe(true);
    expect(formatResourceNames(s.doc, 1, String)).toBe('Anna[50%], Steel[10 kg], Carl');
    s.update('names', (draft) => void setResourceNamesFromText(1, 'Carl')(draft));
    expect(s.doc.assignments.filter((a) => a.taskUid === 1)).toHaveLength(1);
  });

  it('edits calendars and the project calendar with rescheduling', () => {
    const s = new DocumentSession(base());
    s.update('day', setCalendarDay(1, 0, { type: 'nonWorking', hours: [] })); // Mondays off
    expect(s.doc.tasks[1]!.start).toBe('2026-01-06T08:00:00');
    let uid = 0;
    s.update('new', (d) => {
      uid = addCalendar('24h', null)(d);
      d.calendars.find((c) => c.uid === uid)!.days = Array.from({ length: 7 }, () => ({ type: 'working', hours: [{ from: '00:00', to: '24:00' }] }));
      setProjectCalendar(uid)(d);
    });
    expect(s.doc.tasks[1]!.start).toBe('2026-01-05T08:00:00');
    expect(s.doc.tasks[1]!.finish).toBe('2026-01-06T16:00:00'); // 32 h straight
    s.update('rate', updateResource(1, { standardRate: 10, standardRateUnit: 'd' }));
    expect(s.doc.resources[0]!.costRateTables[0]![0]!.standardRate).toBe(10);
    expect(computeSchedule(s.doc).resources.get(1)!.cost).toBe(0);
  });
});
