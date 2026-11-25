import { describe, expect, it } from 'vitest';
import { clearBaseline, saveBaseline, taskVariance } from '../document/baselines.js';
import { setCustomFieldAlias, setCustomFieldValue, taskFieldValue } from '../document/fields.js';
import { DocumentSession } from '../document/session.js';
import { setDuration } from '../document/task-edits.js';
import { buildDisplayRows } from '../document/view-rows.js';
import { parseProjectDocument } from '../model/document.js';
import { TableSettingsSchema } from '../model/view.js';
import { scheduleInPlace } from '../scheduler/schedule.js';
import { assignmentWorkByDay, bucketize, timephasedSource } from '../scheduler/timephased.js';
import { localToMs } from '../time/instant.js';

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
const doc = () => {
  const d = parseProjectDocument({
    project: { startDate: '2026-01-05T08:00:00', defaultCalendarUid: 1 },
    calendars: [standard],
    tasks: [
      { uid: 0, id: 0, name: 'P', outlineLevel: 0, summary: true },
      { uid: 1, id: 1, name: 'Phase', outlineLevel: 1, parentUid: 0, summary: true },
      { uid: 2, id: 2, name: 'Design', outlineLevel: 2, parentUid: 1, duration: { minutes: 3 * D, unit: 'd' }, percentComplete: 100, custom: { text: { '1': 'A' } } },
      { uid: 3, id: 3, name: 'Build', outlineLevel: 2, parentUid: 1, duration: { minutes: 5 * D, unit: 'd' }, percentComplete: 20, custom: { text: { '1': 'B' } } },
      { uid: 4, id: 4, name: 'Go live', outlineLevel: 1, parentUid: 0, milestone: true, duration: { minutes: 0, unit: 'd' } },
    ],
    relations: [
      { predecessorUid: 2, successorUid: 3 },
      { predecessorUid: 3, successorUid: 4 },
    ],
    resources: [{ uid: 1, id: 1, name: 'Anna', type: 'work' }],
    assignments: [{ uid: 1, taskUid: 3, resourceUid: 1, units: 50 }],
  });
  scheduleInPlace(d);
  return d;
};
const settings = (over: Record<string, unknown>) => TableSettingsSchema.parse(over);
const names = (rows: ReturnType<typeof buildDisplayRows>) => rows.map((r) => (r.kind === 'task' ? r.task.name : `[${r.label}]`));

describe('display rows: filter, sort, group', () => {
  it('keeps the outline and collapsed summaries without settings', () => {
    const d = doc();
    expect(names(buildDisplayRows(d, settings({})))).toEqual(['Phase', 'Design', 'Build', 'Go live']);
    d.tasks[1]!.expanded = false;
    expect(names(buildDisplayRows(d, settings({})))).toEqual(['Phase', 'Go live']);
  });

  it('filters with presets and keeps related summary rows', () => {
    const d = doc();
    expect(names(buildDisplayRows(d, settings({ filter: { preset: 'milestones' } })))).toEqual(['Go live']);
    expect(names(buildDisplayRows(d, settings({ filter: { preset: 'incomplete' } })))).toEqual(['Phase', 'Build', 'Go live']);
    expect(names(buildDisplayRows(d, settings({ filter: { preset: 'incomplete', showSummaryRows: false } })))).toEqual(['Build', 'Go live']);
    expect(names(buildDisplayRows(d, settings({ filter: { preset: 'critical' } })))).toEqual(['Phase', 'Design', 'Build', 'Go live']);
    expect(names(buildDisplayRows(d, settings({ filter: { preset: 'custom', conditions: [{ field: 'text1', op: 'eq', value: 'b' }] } })))).toEqual(['Phase', 'Build']);
    expect(names(buildDisplayRows(d, settings({ filter: { preset: 'custom', conditions: [{ field: 'duration', op: 'ge', value: 4 * D }] } })))).toEqual(['Phase', 'Build']);
    expect(names(buildDisplayRows(d, settings({ filter: { preset: 'late' } }), { nowMs: localToMs('2026-02-01T08:00:00') }))).toEqual(['Phase', 'Build', 'Go live']);
  });

  it('sorts within the outline and flat', () => {
    const d = doc();
    expect(names(buildDisplayRows(d, settings({ sort: { keys: [{ field: 'duration', descending: true }] } })))).toEqual(['Phase', 'Build', 'Design', 'Go live']);
    expect(names(buildDisplayRows(d, settings({ sort: { keys: [{ field: 'name' }], keepOutline: false } })))).toEqual(['Build', 'Design', 'Go live', 'Phase']);
  });

  it('groups detail tasks with roll-ups', () => {
    const d = doc();
    const rows = buildDisplayRows(d, settings({ group: { field: 'percentComplete', interval: 50 } }));
    expect(names(rows)).toEqual(['[0]', 'Build', 'Go live', '[100]', 'Design']);
    const g = rows[0]!;
    expect(g.kind === 'group' && g.count).toBe(2);
    const collapsed = buildDisplayRows(d, settings({ group: { field: 'percentComplete', interval: 50 } }), { collapsedGroups: new Set(['g:percentComplete:0']) });
    expect(names(collapsed)).toEqual(['[0]', '[100]', 'Design']);
  });
});

describe('baselines and custom fields', () => {
  it('saves, compares and clears a baseline', () => {
    const s = new DocumentSession(doc());
    s.update('baseline', saveBaseline(0));
    expect(s.doc.tasks[3]!.baselines['0']).toMatchObject({ start: '2026-01-08T08:00:00', finish: '2026-01-14T17:00:00' });
    expect(s.doc.project.baselineDates['0']).toBeTruthy();
    s.update('dur', setDuration(2, { minutes: 5 * D, unit: 'd' }));
    const v = taskVariance(s.doc.tasks[3]!, 0);
    expect(v.startMin).toBe(4 * 24 * 60); // Thu -> Mon: four calendar days later
    expect(taskFieldValue(s.doc, s.doc.tasks[3]!, 'finishVariance')).toEqual({ minutes: 2 * 24 * 60, unit: 'd' });
    s.update('clear', clearBaseline(0));
    expect(s.doc.tasks[3]!.baselines['0']).toBeUndefined();
  });

  it('reads and writes custom fields with aliases', () => {
    const s = new DocumentSession(doc());
    s.update('alias', setCustomFieldAlias('text30', 'OvoTaskID'));
    s.update('value', setCustomFieldValue(2, 'text30', 'task_123'));
    s.update('value', setCustomFieldValue(2, 'number1', 42));
    s.update('value', setCustomFieldValue(2, 'flag3', true));
    expect(taskFieldValue(s.doc, s.doc.tasks[2]!, 'text30')).toBe('task_123');
    expect(s.doc.tasks[2]!.custom.number['1']).toBe(42);
    expect(s.doc.customFields.find((f) => f.index === 30)?.alias).toBe('OvoTaskID');
    s.update('value', setCustomFieldValue(2, 'flag3', false));
    expect(s.doc.tasks[2]!.custom.flag['3']).toBeUndefined();
  });
});

describe('timephased work', () => {
  it('spreads assignment work over working days and buckets by week', () => {
    const d = doc();
    const src = timephasedSource(d);
    const a = d.assignments[0]!; // Build: 5 d from Thu 8 Jan at 50 % -> 4 h per day
    const byDay = assignmentWorkByDay(d, src, a, localToMs('2026-01-01T00:00:00'), localToMs('2026-02-01T00:00:00'));
    expect([...byDay.values()]).toEqual([240, 240, 240, 240, 240]);
    expect(byDay.get(localToMs('2026-01-10T00:00:00'))).toBeUndefined(); // Saturday
    const weeks = [localToMs('2026-01-05T00:00:00'), localToMs('2026-01-12T00:00:00')];
    expect(bucketize(byDay, weeks, localToMs('2026-01-19T00:00:00'))).toEqual([480, 720]);
  });
});
