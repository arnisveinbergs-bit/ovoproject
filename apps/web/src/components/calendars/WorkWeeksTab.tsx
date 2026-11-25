import { STANDARD_HOURS, setCalendarDay, type Calendar, type CalendarDay, type DayType, type TimeRange } from '@ovoproject/core';
import type { Locale } from '@ovoproject/shared';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { session } from '@/app/store';
import { cn } from '@/lib/cn';
import { controlClass } from '../task-info/fields';
import { fmtRanges, sameRanges, validRanges, weekdayName } from './dates';
import { TimeRangesEditor } from './TimeRangesEditor';

interface DayRowProps {
  calendarUid: number;
  weekday: number;
  day: CalendarDay;
  hasBase: boolean;
  /** Working hours the base calendar gives this weekday (shown for "default" days). */
  baseHours: readonly TimeRange[] | null;
  locale: Locale;
}

const DayRow = ({ calendarUid, weekday, day, hasBase, baseHours, locale }: DayRowProps) => {
  const { t } = useTranslation('calendars');
  const [draft, setDraft] = useState<TimeRange[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const name = weekdayName(weekday, locale, 'long');
  const label = t('resources:edit.calendarDay');

  const commitDay = (next: CalendarDay) => session.update(label, setCalendarDay(calendarUid, weekday, next));

  const changeType = (type: DayType) => {
    setDraft(null);
    setError(null);
    if (type === 'working') commitDay({ type, hours: day.hours.length > 0 ? day.hours : baseHours && baseHours.length > 0 ? [...baseHours] : [...STANDARD_HOURS] });
    else commitDay({ type, hours: [] });
  };

  const commitHours = () => {
    if (draft === null) return;
    const valid = validRanges(draft);
    if (!valid) {
      setError(t('workingTime.invalidRange'));
      return;
    }
    setError(null);
    setDraft(null);
    if (!sameRanges(valid, day.hours)) commitDay({ type: 'working', hours: valid });
  };

  const types: DayType[] = hasBase ? ['default', 'working', 'nonWorking'] : ['working', 'nonWorking'];
  const type: DayType = !hasBase && day.type === 'default' ? 'nonWorking' : day.type;

  return (
    <tr className="align-top">
      <th scope="row" className="w-32 border-b py-2 pr-2 text-left font-medium capitalize">
        {name}
      </th>
      <td className="w-56 border-b py-2 pr-2">
        <select className={cn(controlClass, 'h-7')} aria-label={t('workingTime.dayType', { day: name })} value={type} onChange={(e) => changeType(e.target.value as DayType)}>
          {types.map((x) => (
            <option key={x} value={x}>
              {t(`workingTime.type.${x}`)}
            </option>
          ))}
        </select>
      </td>
      <td className="border-b py-2">
        {type === 'working' ? (
          <TimeRangesEditor
            subject={name}
            ranges={draft ?? day.hours}
            onChange={(ranges) => {
              setDraft(ranges);
              if (error) setError(null);
            }}
            onCommit={commitHours}
            error={error}
          />
        ) : type === 'default' ? (
          <span className="text-sm text-fg-muted">{baseHours && baseHours.length > 0 ? fmtRanges(baseHours) : t('workingTime.type.nonWorking')}</span>
        ) : (
          <span className="text-sm text-fg-muted">{'—'}</span>
        )}
      </td>
    </tr>
  );
};

interface WorkWeeksTabProps {
  calendar: Calendar;
  /** Hours of the base calendar per weekday (resolved), when the calendar has a base. */
  baseHoursByWeekday: (readonly TimeRange[] | null)[];
  locale: Locale;
}

/** The default work week: type and working hours of Monday..Sunday. */
export const WorkWeeksTab = ({ calendar, baseHoursByWeekday, locale }: WorkWeeksTabProps) => {
  const { t } = useTranslation('calendars');
  const hasBase = calendar.baseUid !== null;
  return (
    <table className="w-full table-fixed border-collapse text-sm">
      <thead>
        <tr className="text-left text-xs font-medium text-fg-muted">
          <th scope="col" className="w-32 border-b py-1.5 pr-2">
            {t('workingTime.day')}
          </th>
          <th scope="col" className="w-56 border-b py-1.5 pr-2">
            {t('tasks:column.type')}
          </th>
          <th scope="col" className="border-b py-1.5">
            {t('exceptions.hours')}
          </th>
        </tr>
      </thead>
      <tbody>
        {calendar.days.map((day, i) => (
          <DayRow key={`${calendar.uid}-${i}`} calendarUid={calendar.uid} weekday={i} day={day} hasBase={hasBase} baseHours={baseHoursByWeekday[i] ?? null} locale={locale} />
        ))}
      </tbody>
    </table>
  );
};
