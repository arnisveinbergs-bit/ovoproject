import { describe, expect, it } from 'vitest';
import { durationOf, durationValue, minutesPerUnit, parseDuration } from '../duration/index.js';

describe('duration conversion', () => {
  it('uses project settings for days, weeks and months', () => {
    const s = { minutesPerDay: 480, minutesPerWeek: 2400, daysPerMonth: 20 };
    expect(minutesPerUnit('d', s)).toBe(480);
    expect(minutesPerUnit('w', s)).toBe(2400);
    expect(minutesPerUnit('mo', s)).toBe(9600);
    expect(durationOf(10, 'd', s)).toEqual({ minutes: 4800, unit: 'd' });
    expect(durationValue({ minutes: 4800, unit: 'w' }, s)).toBe(2);
  });

  it('treats elapsed units as calendar time', () => {
    expect(minutesPerUnit('ed')).toBe(1440);
    expect(minutesPerUnit('ew')).toBe(10080);
  });

  it('keeps a 7.5 hour day when the project says so', () => {
    const s = { minutesPerDay: 450, minutesPerWeek: 2250, daysPerMonth: 20 };
    expect(durationValue({ minutes: 900, unit: 'd' }, s)).toBe(2);
  });
});

describe('parseDuration', () => {
  it('parses value and unit, decimal comma included', () => {
    expect(parseDuration('10d')).toEqual({ minutes: 4800, unit: 'd' });
    expect(parseDuration('2.5 w')).toEqual({ minutes: 6000, unit: 'w' });
    expect(parseDuration('1,5h')).toEqual({ minutes: 90, unit: 'h' });
    expect(parseDuration('3 days')).toEqual({ minutes: 1440, unit: 'd' });
    expect(parseDuration('2 edays')).toEqual({ minutes: 2880, unit: 'ed' });
  });

  it('falls back to the default unit and rejects garbage', () => {
    expect(parseDuration('4', 'w')).toEqual({ minutes: 9600, unit: 'w' });
    expect(parseDuration('soon')).toBeNull();
    expect(parseDuration('4 fortnights')).toBeNull();
  });
});
