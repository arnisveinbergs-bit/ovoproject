// @vitest-environment node
import { localToMs, parseProjectDocument, scheduleInPlace, type ProjectDocument } from '@ovoproject/core';
import { describe, expect, it } from 'vitest';
import { ZOOM_LEVELS, unitStart } from '../gantt/timescale';
import { monthsBetween } from '../views/calendar/layout';
import { COL_PITCH, GAP_X, GAP_Y, ROW_PITCH, layoutNetwork } from '../views/network/layout';
import { timelineTasksOf } from '../views/timeline/select';
import { buildUsageModel } from '../views/usage/model';
import { buildResourceUsageRows, buildTaskUsageRows, resourceUsageCellOver, taskUsageCellValue } from '../views/usage/rows';
import { buildUsageLayout, type UsageBucket } from '../views/usage/UsageGrid';
import { networkTiles } from './NetworkPrint';
import { printKindOf, printSpan } from './print';
import { splitStrips } from './UsagePrint';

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

const doc = (): ProjectDocument => {
  const d = parseProjectDocument({
    project: { startDate: '2026-01-05T08:00:00', defaultCalendarUid: 1, currencyCode: 'EUR' },
    calendars: [standard],
    tasks: [
      { uid: 0, id: 0, name: 'P', outlineLevel: 0, summary: true },
      { uid: 1, id: 1, name: 'A', outlineLevel: 1, parentUid: 0, duration: { minutes: D, unit: 'd' } },
      { uid: 2, id: 2, name: 'B', outlineLevel: 1, parentUid: 0, duration: { minutes: D, unit: 'd' } },
      { uid: 3, id: 3, name: 'C', outlineLevel: 1, parentUid: 0, duration: { minutes: 2 * D, unit: 'd' } },
    ],
    relations: [{ predecessorUid: 2, successorUid: 3 }],
    resources: [{ uid: 1, id: 1, name: 'Anna', type: 'work', maxUnits: 100 }],
    assignments: [
      { uid: 1, taskUid: 1, resourceUid: 1, units: 100 },
      { uid: 2, taskUid: 2, resourceUid: 1, units: 100 },
    ],
  });
  scheduleInPlace(d);
  return d;
};

const bucket = (x: number, width: number, i: number): UsageBucket => ({ x, width, startMs: i, endMs: i + 1, label: `${i}`, shortLabel: `${i}` });

describe('printKindOf / printSpan', () => {
  it('maps views to page layouts', () => {
    expect(printKindOf('gantt')).toBe('gantt');
    expect(printKindOf('calendar')).toBe('calendar');
    expect(printKindOf('timeline')).toBe('timeline');
    expect(printKindOf('resourceSheet')).toBe('gantt');
    expect(printKindOf('taskUsage')).toBe('usage');
    expect(printKindOf('resourceUsage')).toBe('usage');
    expect(printKindOf('network')).toBe('network');
  });
  it('uses the data extent or the chosen range', () => {
    const s = { dates: 'all' as const, from: '2026-02-01', to: '2026-02-10' };
    expect(printSpan(10, 20, s, localToMs)).toEqual({ min: 10, max: 20 });
    const r = printSpan(10, 20, { ...s, dates: 'range' }, localToMs);
    expect(r.min).toBe(localToMs('2026-02-01T00:00:00'));
    expect(r.max).toBe(localToMs('2026-02-10T23:59:59'));
    const e = printSpan(Infinity, -Infinity, s, localToMs);
    expect(e.max - e.min).toBe(30 * 86_400_000);
  });
});

describe('splitStrips', () => {
  it('cuts at bucket boundaries, first strip narrower', () => {
    const buckets = Array.from({ length: 10 }, (_, i) => bucket(i * 50, 50, i));
    const strips = splitStrips(buckets, 120, 200);
    expect(strips.map((s) => s.buckets.length)).toEqual([2, 4, 4]);
    expect(strips[0]).toMatchObject({ x0: 0, x1: 100 });
    expect(strips[1]).toMatchObject({ x0: 100, x1: 300 });
    expect(strips[2]).toMatchObject({ x0: 300, x1: 500 });
  });
  it('gives an oversized bucket a strip of its own and handles no buckets', () => {
    const strips = splitStrips([bucket(0, 300, 0), bucket(300, 40, 1)], 100, 100);
    expect(strips.map((s) => s.buckets.length)).toEqual([1, 1]);
    expect(splitStrips([], 100, 100)).toEqual([]);
  });
});

describe('networkTiles', () => {
  it('tiles whole columns and rows, down first then across', () => {
    const d = doc();
    const lay = layoutNetwork(d.tasks, d.relations);
    // Columns: [P, A, B] then [C] → 2 columns, 3 rows.
    expect(lay.columns.length).toBe(2);
    const tiles = networkTiles(lay, COL_PITCH - GAP_X + 1, 2 * ROW_PITCH - GAP_Y + 1, 1);
    expect(tiles.map((t) => [t.col0, t.row0, t.cols, t.rows])).toEqual([
      [0, 0, 1, 2],
      [0, 2, 1, 1],
      [1, 0, 1, 2],
      [1, 2, 1, 1],
    ]);
    expect(tiles[0]).toMatchObject({ x: -GAP_X / 2, y: -GAP_Y / 2, w: COL_PITCH, h: 2 * ROW_PITCH });
  });
  it('fits more columns on a page when zoomed out and yields one page when empty', () => {
    const d = doc();
    const lay = layoutNetwork(d.tasks, d.relations);
    expect(networkTiles(lay, COL_PITCH + 10, 3 * ROW_PITCH, 0.5)).toHaveLength(1);
    expect(networkTiles({ columns: [] }, 500, 500, 1)).toHaveLength(1);
  });
});

describe('usage rows for printing', () => {
  it('builds expanded task rows with assignment values per bucket', () => {
    const d = doc();
    const z = ZOOM_LEVELS[6]!; // weeks / days
    const start = localToMs('2026-01-05T08:00:00');
    const origin = unitStart(start, z.top, 1);
    const end = start + 14 * 86_400_000;
    const model = buildUsageModel(d, 1, origin, end);
    const rows = buildTaskUsageRows(model, undefined, new Set());
    expect(rows.map((r) => r.key)).toEqual(['t:1', 'a:1', 't:2', 'a:2', 't:3']);
    const lay = buildUsageLayout(z, origin, end, 1, 'en');
    const monday = lay.buckets.find((b) => b.startMs === localToMs('2026-01-05T00:00:00'))!;
    expect(taskUsageCellValue(model, new Map(), rows[1]!, monday.startMs, monday.endMs)).toBe(480);
    expect(taskUsageCellValue(model, new Map(), rows[0]!, monday.startMs, monday.endMs)).toBe(480);
    expect(taskUsageCellValue(model, new Map(), rows[4]!, monday.startMs, monday.endMs)).toBe(0);
    const resourceRows = buildResourceUsageRows(model, undefined, new Set());
    expect(resourceRows.map((r) => r.key)).toEqual(['r:1', 'a:1', 'a:2']);
    expect(resourceUsageCellOver(model, resourceRows[0]!, monday.startMs, monday.endMs)).toBe(true);
    // Collapsed resources print without their assignment rows; the filter drops tasks.
    expect(buildResourceUsageRows(model, undefined, new Set([1])).map((r) => r.key)).toEqual(['r:1']);
    expect(buildResourceUsageRows(model, new Set([2]), new Set()).map((r) => r.key)).toEqual(['r:1', 'a:2']);
  });
});

describe('calendar months and timeline tasks', () => {
  it('lists one month page per month of the span', () => {
    const months = monthsBetween(localToMs('2026-11-20T08:00:00'), localToMs('2027-02-03T17:00:00'));
    expect(months).toEqual([Date.UTC(2026, 10, 1), Date.UTC(2026, 11, 1), Date.UTC(2027, 0, 1), Date.UTC(2027, 1, 1)]);
    expect(monthsBetween(5, 5)).toEqual([Date.UTC(1970, 0, 1)]);
  });
  it('shows pinned tasks, else level-1 tasks and milestones', () => {
    const d = doc();
    const tasks = d.tasks.filter((x) => !x.blank);
    expect(timelineTasksOf(tasks, [3]).map((x) => x.uid)).toEqual([3]);
    expect(timelineTasksOf(tasks, []).map((x) => x.uid)).toEqual([1, 2, 3]);
  });
});
