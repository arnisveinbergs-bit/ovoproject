import {
  STANDARD_HOURS,
  msToDate,
  removeCalendarException,
  upsertCalendarException,
  type Calendar,
  type CalendarException,
  type LocalDate,
  type TimeRange,
} from '@ovoproject/core';
import { LOCALE_TAGS, type Locale } from '@ovoproject/shared';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { session } from '@/app/store';
import { cn } from '@/lib/cn';
import { Button } from '@/ui/button';
import { CheckboxField, SelectField, TextField } from '../task-info/fields';
import { fmtLocalDate, fmtRanges, todayMs, validRanges, weekdayName } from './dates';
import { TimeRangesEditor } from './TimeRangesEditor';

type RecurrenceKind = 'none' | 'daily' | 'weekly' | 'monthly' | 'yearly';
const RECURRENCES: readonly RecurrenceKind[] = ['none', 'daily', 'weekly', 'monthly', 'yearly'];

interface Draft {
  name: string;
  from: string;
  to: string;
  working: boolean;
  hours: TimeRange[];
  recurrence: RecurrenceKind;
  frequency: string;
  weekDays: boolean[];
}

const isDate = (s: string): s is LocalDate => /^\d{4}-\d{2}-\d{2}$/.test(s);

const toDraft = (ex: CalendarException): Draft => ({
  name: ex.name ?? '',
  from: ex.from,
  to: ex.to,
  working: ex.working,
  hours: ex.hours.length > 0 ? [...ex.hours] : [...STANDARD_HOURS],
  recurrence: ex.recurrence?.type ?? 'none',
  frequency: String(ex.recurrence?.frequency ?? 1),
  weekDays: ex.recurrence?.weekDays ?? Array.from({ length: 7 }, (_, i) => i === 0),
});

const newDraft = (from: LocalDate, to: LocalDate): Draft => ({
  name: '',
  from,
  to,
  working: false,
  hours: [...STANDARD_HOURS],
  recurrence: 'none',
  frequency: '1',
  weekDays: Array.from({ length: 7 }, (_, i) => i === 0),
});

const monthDay = (date: LocalDate, locale: Locale): string =>
  new Intl.DateTimeFormat(LOCALE_TAGS[locale], { day: 'numeric', month: 'long', timeZone: 'UTC' }).format(new Date(`${date}T00:00:00Z`));

/** One-line description of an exception's recurrence pattern. */
export const recurrenceSummary = (ex: CalendarException, locale: Locale, t: (key: string, o?: Record<string, unknown>) => string): string => {
  const rec = ex.recurrence;
  if (!rec) return '—';
  const count = rec.frequency;
  switch (rec.type) {
    case 'daily':
      return t('exceptions.dailySummary', { count });
    case 'weekly': {
      const days = (rec.weekDays ?? [])
        .map((on, i) => (on ? weekdayName(i, locale, 'short') : null))
        .filter((x): x is string => x !== null)
        .join(', ');
      return t('exceptions.weeklySummary', { count, days: days || '—' });
    }
    case 'monthly':
      return t('exceptions.monthlySummary', { count, day: rec.dayNumber ?? Number(ex.from.slice(8, 10)) });
    case 'yearly':
      return t('exceptions.yearlySummary', { count, date: monthDay(ex.from, locale) });
    default:
      return '—';
  }
};

interface ExceptionsTabProps {
  calendar: Calendar;
  /** Dates a new exception starts with (the month view selection). */
  prefill: { from: LocalDate; to: LocalDate } | null;
  locale: Locale;
}

/** Non-working days and special working days of a calendar (holidays, overtime weekends). */
export const ExceptionsTab = ({ calendar, prefill, locale }: ExceptionsTabProps) => {
  const { t } = useTranslation('calendars');
  const id = useId();
  const [editing, setEditing] = useState<{ index: number | null; draft: Draft } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const label = t('resources:edit.exception');

  const startNew = () => {
    const from = prefill?.from ?? msToDate(todayMs());
    setError(null);
    setEditing({ index: null, draft: newDraft(from, prefill?.to ?? from) });
  };

  const patch = (p: Partial<Draft>) => {
    setEditing((e) => (e ? { ...e, draft: { ...e.draft, ...p } } : e));
    if (error) setError(null);
  };

  const save = () => {
    if (!editing) return;
    const d = editing.draft;
    if (!isDate(d.from) || !isDate(d.to)) return setError(t('exceptions.invalidDates'));
    if (d.to < d.from) return setError(t('exceptions.invalidDates'));
    const frequency = Number(d.frequency);
    if (d.recurrence !== 'none' && (!Number.isInteger(frequency) || frequency < 1)) return setError(t('exceptions.invalidFrequency'));
    let hours: TimeRange[] = [];
    if (d.working) {
      const valid = validRanges(d.hours);
      if (!valid || valid.length === 0) return setError(t('workingTime.invalidRange'));
      hours = valid;
    }
    const dayNumber = Number(d.from.slice(8, 10));
    const monthNumber = Number(d.from.slice(5, 7));
    const recurrence: CalendarException['recurrence'] =
      d.recurrence === 'none'
        ? null
        : d.recurrence === 'weekly'
          ? { type: 'weekly', frequency, weekDays: d.weekDays }
          : d.recurrence === 'monthly'
            ? { type: 'monthly', frequency, dayNumber }
            : d.recurrence === 'yearly'
              ? { type: 'yearly', frequency, dayNumber, monthNumber }
              : { type: 'daily', frequency };
    const exception: CalendarException = { name: d.name.trim() || null, from: d.from, to: d.to, working: d.working, hours, recurrence };
    const index = editing.index;
    session.update(label, (d) => {
      upsertCalendarException(calendar.uid, index, exception)(d);
    });
    setEditing(null);
    setError(null);
  };

  const nameOf = (ex: CalendarException, i: number) => ex.name || t('exceptions.unnamed', { n: i + 1 });

  return (
    <div className="flex flex-col gap-3">
      <table className="w-full table-fixed border-collapse text-sm">
        <thead>
          <tr className="text-left text-xs font-medium text-fg-muted">
            <th scope="col" className="border-b py-1.5 pr-2">
              {t('exceptions.name')}
            </th>
            <th scope="col" className="w-28 border-b py-1.5 pr-2">
              {t('exceptions.from')}
            </th>
            <th scope="col" className="w-28 border-b py-1.5 pr-2">
              {t('exceptions.to')}
            </th>
            <th scope="col" className="w-40 border-b py-1.5 pr-2">
              {t('exceptions.hours')}
            </th>
            <th scope="col" className="w-44 border-b py-1.5 pr-2">
              {t('exceptions.recurrence')}
            </th>
            <th scope="col" className="w-20 border-b py-1.5" />
          </tr>
        </thead>
        <tbody>
          {calendar.exceptions.map((ex, i) => (
            <tr key={i} className={cn('align-top', editing?.index === i && 'bg-surface-2/60')}>
              <td className="border-b py-1.5 pr-2 truncate">{nameOf(ex, i)}</td>
              <td className="border-b py-1.5 pr-2 tabular-nums">{fmtLocalDate(ex.from, locale)}</td>
              <td className="border-b py-1.5 pr-2 tabular-nums">{fmtLocalDate(ex.to, locale)}</td>
              <td className="border-b py-1.5 pr-2 truncate tabular-nums">{ex.working ? fmtRanges(ex.hours) : t('workingTime.type.nonWorking')}</td>
              <td className="border-b py-1.5 pr-2 truncate">{recurrenceSummary(ex, locale, t)}</td>
              <td className="border-b py-1.5">
                <div className="flex gap-0.5">
                  <Button
                    size="sm"
                    className="h-7 w-7 px-0 text-fg-muted hover:text-fg"
                    aria-label={t('exceptions.edit', { name: nameOf(ex, i) })}
                    title={t('exceptions.edit', { name: nameOf(ex, i) })}
                    onClick={() => {
                      setError(null);
                      setEditing({ index: i, draft: toDraft(ex) });
                    }}
                  >
                    <Pencil className="h-4 w-4" />
                  </Button>
                  <Button
                    size="sm"
                    className="h-7 w-7 px-0 text-fg-muted hover:text-danger"
                    aria-label={t('exceptions.remove', { name: nameOf(ex, i) })}
                    title={t('exceptions.remove', { name: nameOf(ex, i) })}
                    onClick={() => {
                      if (editing?.index === i) setEditing(null);
                      session.update(label, removeCalendarException(calendar.uid, i));
                    }}
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
              </td>
            </tr>
          ))}
          {calendar.exceptions.length === 0 ? (
            <tr>
              <td colSpan={6} className="border-b py-3 text-center text-fg-muted">
                {t('exceptions.empty')}
              </td>
            </tr>
          ) : null}
        </tbody>
      </table>

      {editing ? (
        <form
          className="grid grid-cols-1 gap-x-6 gap-y-3 rounded-md border bg-surface-2/40 p-3 sm:grid-cols-2"
          aria-label={editing.index === null ? t('exceptions.add') : t('exceptions.edit', { name: editing.draft.name || t('exceptions.unnamed', { n: editing.index + 1 }) })}
          onSubmit={(e) => {
            e.preventDefault();
            save();
          }}
        >
          <TextField id={`${id}-name`} label={t('exceptions.name')} value={editing.draft.name} onCommit={(name) => patch({ name })} autoComplete="off" className="sm:col-span-2" />
          <TextField id={`${id}-from`} label={t('exceptions.from')} type="date" value={editing.draft.from} onCommit={(from) => patch({ from })} />
          <TextField id={`${id}-to`} label={t('exceptions.to')} type="date" value={editing.draft.to} onCommit={(to) => patch({ to })} />
          <CheckboxField id={`${id}-working`} label={t('exceptions.working')} checked={editing.draft.working} onChange={(working) => patch({ working })} />
          {editing.draft.working ? (
            <TimeRangesEditor subject={editing.draft.name || t('exceptions.name')} ranges={editing.draft.hours} onChange={(hours) => patch({ hours })} className="sm:col-span-2" />
          ) : null}
          <SelectField
            id={`${id}-recurrence`}
            label={t('exceptions.recurrence')}
            value={editing.draft.recurrence}
            options={RECURRENCES.map((r) => ({ value: r, label: t(`exceptions.pattern.${r}`) }))}
            onChange={(recurrence) => patch({ recurrence })}
          />
          {editing.draft.recurrence !== 'none' ? (
            <TextField
              id={`${id}-frequency`}
              label={t('exceptions.frequency')}
              type="number"
              min={1}
              step={1}
              inputMode="numeric"
              value={editing.draft.frequency}
              onCommit={(frequency) => patch({ frequency })}
            />
          ) : null}
          {editing.draft.recurrence === 'weekly' ? (
            <fieldset className="flex flex-wrap gap-x-4 gap-y-1 sm:col-span-2">
              <legend className="mb-1 text-xs font-medium text-fg-muted">{t('exceptions.weekDays')}</legend>
              {editing.draft.weekDays.map((on, i) => (
                <label key={i} className="flex items-center gap-1.5 text-sm capitalize select-none">
                  <input
                    type="checkbox"
                    className="h-4 w-4 accent-accent"
                    checked={on}
                    onChange={(e) => patch({ weekDays: editing.draft.weekDays.map((x, j) => (j === i ? e.target.checked : x)) })}
                  />
                  {weekdayName(i, locale, 'short')}
                </label>
              ))}
            </fieldset>
          ) : null}
          {editing.draft.recurrence === 'yearly' && isDate(editing.draft.from) ? (
            <p className="text-xs text-fg-muted sm:col-span-2">{t('exceptions.yearlySummary', { count: Number(editing.draft.frequency) || 1, date: monthDay(editing.draft.from, locale) })}</p>
          ) : null}
          {error ? (
            <p role="alert" className="text-xs text-danger sm:col-span-2">
              {error}
            </p>
          ) : null}
          <div className="flex justify-end gap-2 sm:col-span-2">
            <Button variant="outline" onClick={() => setEditing(null)}>
              {t('common:action.cancel')}
            </Button>
            <Button variant="primary" type="submit">
              {t('exceptions.save')}
            </Button>
          </div>
        </form>
      ) : (
        <div>
          <Button variant="outline" size="sm" onClick={startNew}>
            <Plus className="h-3.5 w-3.5" />
            {t('exceptions.add')}
          </Button>
        </div>
      )}
    </div>
  );
};
