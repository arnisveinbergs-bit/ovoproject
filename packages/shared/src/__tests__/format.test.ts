import { describe, expect, it } from 'vitest';
import { parseDuration } from '@ovoproject/core';
import { detectLocale } from '../config.js';
import { fmtDate, fmtDateTime, fmtDuration, localDateTimeToDate } from '../format.js';
import { unitAliases } from '../i18n/units.js';

describe('formatting', () => {
  it('formats wall-clock dates per locale', () => {
    expect(fmtDate('2026-11-25T08:00:00', 'lv')).toBe('25.11.2026');
    expect(fmtDate('2026-11-25T08:00:00', 'en')).toBe('25/11/2026');
    expect(fmtDateTime('2026-11-25T08:00:00', 'lv')).toMatch(/25\.11\.2026,? 08:00/);
    expect(localDateTimeToDate('2026-11-25T08:00:00').getHours()).toBe(8);
  });

  it('formats durations with localized units and decimals', () => {
    expect(fmtDuration({ minutes: 4800, unit: 'd' }, 'en')).toBe('10 d');
    expect(fmtDuration({ minutes: 4862.4, unit: 'd' }, 'lv')).toBe('10,13 d');
    expect(fmtDuration({ minutes: 2400, unit: 'w' }, 'lv')).toBe('1 ned');
    expect(fmtDuration({ minutes: 4800, unit: 'd' }, 'en', undefined, true)).toBe('10 d?');
  });

  it('parses localized unit spellings', () => {
    expect(parseDuration('2 ned', 'd', undefined, unitAliases('lv'))).toEqual({ minutes: 4800, unit: 'w' });
    expect(parseDuration('3 дня', 'd', undefined, unitAliases('ru'))).toEqual({ minutes: 1440, unit: 'd' });
    expect(parseDuration('2 weken', 'd', undefined, unitAliases('nl'))).toEqual({ minutes: 4800, unit: 'w' });
    expect(parseDuration('5d', 'd', undefined, unitAliases('uk'))).toEqual({ minutes: 2400, unit: 'd' });
  });

  it('detects the UI language', () => {
    expect(detectLocale('nl')).toBe('nl');
    expect(detectLocale(null, ['ru-RU', 'en'])).toBe('ru');
    expect(detectLocale(null, ['de-DE'])).toBe('lv');
  });
});
