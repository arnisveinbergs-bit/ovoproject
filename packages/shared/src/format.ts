import type { Duration, DurationUnit, LocalDateTime, TimeSettings } from '@ovoproject/core';
import { DEFAULT_TIME_SETTINGS, durationValue } from '@ovoproject/core';
import { LOCALE_TAGS, type Locale } from './config.js';
import { unitLabel } from './i18n/units.js';

/** Parse a wall-clock `YYYY-MM-DDTHH:mm:ss` into a Date in the runtime's local zone (display only). */
export const localDateTimeToDate = (value: LocalDateTime): Date => {
  const [d, t] = value.split('T') as [string, string];
  const [y, m, day] = d.split('-').map(Number) as [number, number, number];
  const [h, mi, s] = t.split(':').map(Number) as [number, number, number];
  return new Date(y, m - 1, day, h, mi, s ?? 0);
};

export const dateToLocalDateTime = (date: Date): LocalDateTime => {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())}T${p(date.getHours())}:${p(date.getMinutes())}:${p(date.getSeconds())}`;
};

export type WeekStart = 'mon' | 'sun';

/** All shipped languages start the week on Monday (English follows British conventions). */
export const defaultWeekStart = (_locale: Locale): WeekStart => 'mon';

const dtfCache = new Map<string, Intl.DateTimeFormat>();
const dtf = (locale: Locale, opts: Intl.DateTimeFormatOptions) => {
  const key = locale + JSON.stringify(opts);
  let f = dtfCache.get(key);
  if (!f) {
    f = new Intl.DateTimeFormat(LOCALE_TAGS[locale], opts);
    dtfCache.set(key, f);
  }
  return f;
};

/** "25.11.2026" / "25/11/2026" according to the locale (numeric, 4-digit year). */
export const fmtDate = (value: LocalDateTime | null | undefined, locale: Locale): string =>
  value ? dtf(locale, { day: '2-digit', month: '2-digit', year: 'numeric' }).format(localDateTimeToDate(value)) : '';

/** Date with time (24 h everywhere), e.g. "25.11.2026 08:00". */
export const fmtDateTime = (value: LocalDateTime | null | undefined, locale: Locale): string =>
  value
    ? dtf(locale, { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }).format(
        localDateTimeToDate(value),
      )
    : '';

/** Short date for Gantt bars and timescales: "25 Nov" / "25. nov.". */
export const fmtShortDate = (value: LocalDateTime | null | undefined, locale: Locale): string =>
  value ? dtf(locale, { day: 'numeric', month: 'short' }).format(localDateTimeToDate(value)) : '';

const nfCache = new Map<string, Intl.NumberFormat>();
export const fmtNumber = (value: number, locale: Locale, opts: Intl.NumberFormatOptions = {}): string => {
  const key = locale + JSON.stringify(opts);
  let f = nfCache.get(key);
  if (!f) {
    f = new Intl.NumberFormat(LOCALE_TAGS[locale], opts);
    nfCache.set(key, f);
  }
  return f.format(value);
};

export const fmtPercent = (value: number, locale: Locale): string =>
  fmtNumber(value / 100, locale, { style: 'percent', maximumFractionDigits: 0 });

export const fmtCurrency = (value: number, locale: Locale, currency: string, digits = 2): string => {
  try {
    return fmtNumber(value, locale, { style: 'currency', currency, maximumFractionDigits: digits, minimumFractionDigits: digits });
  } catch {
    return `${fmtNumber(value, locale, { maximumFractionDigits: digits })} ${currency}`;
  }
};

/**
 * "10 d", "2,5 ned" (lv) — value in the duration's own unit with the localized unit label.
 * Fractions are shown with up to two decimals, as MS Project does.
 */
export const fmtDuration = (
  d: Duration | null | undefined,
  locale: Locale,
  settings: TimeSettings = DEFAULT_TIME_SETTINGS,
  estimated = false,
): string => {
  if (!d) return '';
  const value = durationValue(d, settings);
  return `${fmtNumber(value, locale, { maximumFractionDigits: 2 })} ${unitLabel(d.unit as DurationUnit, locale)}${estimated ? '?' : ''}`;
};

/** Work is shown in hours regardless of the stored unit unless the unit is minutes. */
export const fmtWork = (d: Duration | null | undefined, locale: Locale): string => {
  if (!d) return '';
  const hours = d.minutes / 60;
  return `${fmtNumber(hours, locale, { maximumFractionDigits: 2 })} ${unitLabel('h', locale)}`;
};
