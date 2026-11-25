import { describe, expect, it } from 'vitest';
import { WorkingCalendar } from '../time/working-calendar.js';
import { HOUR_MS, localToMs, msToLocal } from '../time/instant.js';

const std = WorkingCalendar.standard();
const at = (s: string) => localToMs(s);
const show = (ms: number) => msToLocal(ms);
const D = 8 * HOUR_MS;

describe('WorkingCalendar (Standard 8-12, 13-17)', () => {
  it('adds working time inside a day and across the lunch break', () => {
    expect(show(std.addWorkingMs(at('2026-01-05T08:00:00'), D))).toBe('2026-01-05T17:00:00'); // Monday
    expect(show(std.addWorkingMs(at('2026-01-05T15:00:00'), 4 * HOUR_MS))).toBe('2026-01-06T10:00:00');
    expect(show(std.addWorkingMs(at('2026-01-05T11:00:00'), 2 * HOUR_MS))).toBe('2026-01-05T14:00:00');
  });

  it('skips weekends in both directions', () => {
    expect(show(std.addWorkingMs(at('2026-01-09T08:00:00'), 2 * D))).toBe('2026-01-12T17:00:00'); // Fri -> Mon
    expect(show(std.subtractWorkingMs(at('2026-01-12T17:00:00'), 2 * D))).toBe('2026-01-09T08:00:00');
    expect(show(std.subtractWorkingMs(at('2026-01-13T08:00:00'), D))).toBe('2026-01-12T08:00:00');
  });

  it('handles fractional durations with seconds', () => {
    // 10.13 d = 4862.4 min: 10 days + 62.4 min -> 09:02:24 on the 11th working day
    const finish = std.addWorkingMs(at('2026-01-05T08:00:00'), 4862.4 * 60_000);
    expect(show(finish)).toBe('2026-01-19T09:02:24');
  });

  it('finds next and previous working time', () => {
    expect(show(std.nextWorkingTime(at('2026-01-05T17:00:00')))).toBe('2026-01-06T08:00:00');
    expect(show(std.nextWorkingTime(at('2026-01-10T10:00:00')))).toBe('2026-01-12T08:00:00'); // Saturday
    expect(show(std.nextWorkingTime(at('2026-01-05T12:30:00')))).toBe('2026-01-05T13:00:00');
    expect(show(std.prevWorkingTime(at('2026-01-05T08:00:00')))).toBe('2026-01-02T17:00:00');
    expect(show(std.prevWorkingTime(at('2026-01-05T12:30:00')))).toBe('2026-01-05T12:00:00');
    expect(show(std.prevWorkingTime(at('2026-01-05T17:00:00')))).toBe('2026-01-05T17:00:00');
  });

  it('measures working time between instants', () => {
    expect(std.workingMsBetween(at('2026-01-05T08:00:00'), at('2026-01-12T17:00:00'))).toBe(6 * D);
    expect(std.workingMsBetween(at('2026-01-05T17:00:00'), at('2026-01-06T08:00:00'))).toBe(0);
    expect(std.workingMsBetween(at('2026-01-06T08:00:00'), at('2026-01-05T08:00:00'))).toBe(-D);
  });

  it('applies exceptions and base calendars', () => {
    const base = WorkingCalendar.standard(1);
    const derived = new WorkingCalendar(
      {
        uid: 2,
        guid: null,
        name: 'Person',
        baseUid: 1,
        resourceUid: null,
        days: Array.from({ length: 7 }, () => ({ type: 'default' as const, hours: [] })),
        exceptions: [
          { name: 'Holiday', from: '2026-01-06', to: '2026-01-06', working: false, hours: [], recurrence: null },
          { name: 'Half day', from: '2026-01-07', to: '2026-01-07', working: true, hours: [{ from: '08:00', to: '12:00' }], recurrence: null },
        ],
        workWeeks: [],
      },
      base,
    );
    expect(derived.isWorkingDay(at('2026-01-05T00:00:00'))).toBe(true);
    expect(derived.isWorkingDay(at('2026-01-06T00:00:00'))).toBe(false);
    // Mon 8:00 + 2 days: Mon (8h), Tue holiday, Wed 4h, Thu 4h -> Thu 12:00
    expect(show(derived.addWorkingMs(at('2026-01-05T08:00:00'), 2 * D))).toBe('2026-01-08T12:00:00');
  });

  it('expands recurring exceptions (yearly by date)', () => {
    const cal = new WorkingCalendar(
      {
        ...WorkingCalendar.standard().calendar,
        exceptions: [
          {
            name: 'Christmas',
            from: '2025-12-25',
            to: '2030-12-25',
            working: false,
            hours: [],
            recurrence: { type: 'yearly', frequency: 1, dayNumber: 25, monthNumber: 12 },
          },
        ],
      },
      null,
    );
    expect(cal.isWorkingDay(at('2026-12-25T00:00:00'))).toBe(false); // Friday
    expect(cal.isWorkingDay(at('2026-12-24T00:00:00'))).toBe(true);
  });
});
