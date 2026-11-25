import { describe, expect, it } from 'vitest';
import { DAY_MS, HOUR_MS, ZOOM_LEVELS, fitZoom, msToX, snapMs, tierCells, unitLabels, unitStart, xToMs, zoomIn, zoomOut } from './timescale';

const d = (y: number, m: number, day: number, h = 0) => Date.UTC(y, m - 1, day, h);

describe('timescale', () => {
  it('orders zoom levels from coarsest to finest with stable ids', () => {
    for (let i = 1; i < ZOOM_LEVELS.length; i++) expect(ZOOM_LEVELS[i]!.pxPerDay).toBeGreaterThan(ZOOM_LEVELS[i - 1]!.pxPerDay);
    expect(new Set(ZOOM_LEVELS.map((z) => z.id)).size).toBe(ZOOM_LEVELS.length);
    expect(ZOOM_LEVELS[ZOOM_LEVELS.length - 1]).toMatchObject({ top: 'day', bottom: 'hour', pxPerDay: 72 });
  });

  it('round-trips msToX / xToMs', () => {
    const origin = d(2026, 1, 1);
    const ms = d(2026, 3, 17, 9);
    const x = msToX(ms, origin, 48);
    expect(x).toBeCloseTo((75 + 9 / 24) * 48, 6);
    expect(xToMs(x, origin, 48)).toBeCloseTo(ms, 3);
    expect(msToX(origin, origin, 14)).toBe(0);
  });

  it('builds week cells starting on Monday or Sunday', () => {
    // 25 Nov 2026 is a Wednesday.
    const mon = tierCells('week', d(2026, 11, 25), d(2026, 12, 10), 1, 'en-GB');
    expect(mon[0]!.startMs).toBe(d(2026, 11, 23));
    expect(mon[0]!.endMs).toBe(d(2026, 11, 30));
    expect(mon[0]!.label).toBe('23 Nov');
    expect(mon[0]!.shortLabel).toBe('23');
    expect(mon.length).toBe(3);
    expect(mon[mon.length - 1]!.endMs).toBeGreaterThanOrEqual(d(2026, 12, 10));

    const sun = tierCells('week', d(2026, 11, 25), d(2026, 12, 10), 0, 'en');
    expect(sun[0]!.startMs).toBe(d(2026, 11, 22));
    expect(new Date(sun[0]!.startMs).getUTCDay()).toBe(0);
  });

  it('labels months, quarters, years, days and hours for a locale', () => {
    expect(unitLabels(d(2026, 1, 1), 'month', 'en')).toEqual({ label: 'Jan 2026', shortLabel: 'Jan' });
    expect(unitLabels(d(2026, 11, 1), 'quarter', 'en')).toEqual({ label: 'Q4 2026', shortLabel: 'Q4' });
    expect(unitLabels(d(2026, 8, 1), 'halfYear', 'en').label).toBe('H2 2026');
    expect(unitLabels(d(2026, 1, 1), 'year', 'en').label).toBe('2026');
    // Wednesday 25 Nov: weekday initial plus day number.
    expect(unitLabels(d(2026, 11, 25), 'day', 'en')).toEqual({ label: 'W 25', shortLabel: '25' });
    expect(unitLabels(d(2026, 11, 25, 8), 'hour', 'en').label).toBe('08');
    // Latvian month names are lower case with a trailing dot.
    expect(unitLabels(d(2026, 1, 1), 'month', 'lv-LV').shortLabel.toLowerCase()).toContain('janv');
  });

  it('aligns unit starts and covers the range with month cells', () => {
    expect(unitStart(d(2026, 11, 25, 13), 'quarter')).toBe(d(2026, 10, 1));
    expect(unitStart(d(2026, 11, 25, 13), 'halfYear')).toBe(d(2026, 7, 1));
    expect(unitStart(d(2026, 11, 25, 13), 'day')).toBe(d(2026, 11, 25));
    expect(unitStart(d(2026, 11, 25, 13), 'hour')).toBe(d(2026, 11, 25, 13));
    const months = tierCells('month', d(2026, 1, 15), d(2026, 4, 2), 1, 'en');
    expect(months.map((c) => c.shortLabel)).toEqual(['Jan', 'Feb', 'Mar', 'Apr']);
    expect(months[1]!.startMs).toBe(d(2026, 2, 1));
    expect(months[1]!.endMs).toBe(d(2026, 3, 1));
    expect(tierCells('month', 10, 5, 1, 'en')).toEqual([]);
  });

  it('snaps to whole days except at the hour zoom', () => {
    const noon = d(2026, 3, 10, 12);
    expect(snapMs(noon + 1, 'day')).toBe(d(2026, 3, 11));
    expect(snapMs(noon - 1, 'week')).toBe(d(2026, 3, 10));
    expect(snapMs(d(2026, 3, 10, 9) + 29 * 60_000, 'hour')).toBe(d(2026, 3, 10, 9));
    expect(snapMs(d(2026, 3, 10, 9) + 31 * 60_000, 'hour')).toBe(d(2026, 3, 10, 10));
    expect(HOUR_MS * 24).toBe(DAY_MS);
  });

  it('fits the finest zoom whose span fits and clamps zoomIn/zoomOut', () => {
    expect(fitZoom(30 * DAY_MS, 1200).id).toBe('weeks-days-narrow');
    expect(fitZoom(5 * DAY_MS, 1200).id).toBe('days-hours');
    expect(fitZoom(10 * 365 * DAY_MS, 300).id).toBe(ZOOM_LEVELS[0]!.id);
    const coarsest = ZOOM_LEVELS[0]!;
    const finest = ZOOM_LEVELS[ZOOM_LEVELS.length - 1]!;
    expect(zoomOut(coarsest)).toBe(coarsest);
    expect(zoomIn(finest)).toBe(finest);
    expect(zoomIn(coarsest)).toBe(ZOOM_LEVELS[1]);
    expect(zoomOut(finest)).toBe(ZOOM_LEVELS[ZOOM_LEVELS.length - 2]);
  });
});
