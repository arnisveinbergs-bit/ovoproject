import { msToDate, type WorkingCalendar } from '@ovoproject/core';
import type { Locale } from '@ovoproject/shared';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/cn';
import { Button } from '@/ui/button';
import { addMonths, fmtLocalDate, monthGrid, monthTitle, sameMonth, weekdayName } from './dates';

export interface DayRange {
  from: number;
  to: number;
}

interface MonthGridProps {
  calendar: WorkingCalendar;
  /** The same calendar without its exceptions: days that differ are shown as exceptions. */
  baseline: WorkingCalendar;
  monthStart: number;
  onMonthChange: (monthStart: number) => void;
  selection: DayRange | null;
  /** `extend` is true for Shift+click: the range grows from its anchor to the clicked day. */
  onSelect: (dayMs: number, extend: boolean) => void;
  locale: Locale;
}

const sameIntervals = (a: readonly (readonly [number, number])[], b: readonly (readonly [number, number])[]) =>
  a.length === b.length && a.every((x, i) => x[0] === b[i]![0] && x[1] === b[i]![1]);

export type DayStatus = 'working' | 'nonWorking' | 'exception';

export const dayStatus = (calendar: WorkingCalendar, baseline: WorkingCalendar, dayMs: number): DayStatus => {
  const ivs = calendar.dayIntervals(dayMs);
  if (!sameIntervals(ivs, baseline.dayIntervals(dayMs))) return 'exception';
  return ivs.length > 0 ? 'working' : 'nonWorking';
};

const statusClass: Record<DayStatus, string> = {
  working: 'bg-surface text-fg hover:bg-surface-2',
  nonWorking: 'bg-surface-2 text-fg-muted hover:bg-border',
  exception: 'bg-accent-soft text-fg hover:opacity-80',
};

export const legendSwatch: Record<DayStatus, string> = {
  working: 'bg-surface',
  nonWorking: 'bg-surface-2',
  exception: 'bg-accent-soft',
};

/** Monday-first month view of one calendar; click selects a day, Shift+click a range. */
export const MonthGrid = ({ calendar, baseline, monthStart, onMonthChange, selection, onSelect, locale }: MonthGridProps) => {
  const { t } = useTranslation('calendars');
  const days = monthGrid(monthStart);
  const weeks = Array.from({ length: 6 }, (_, w) => days.slice(w * 7, w * 7 + 7));
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between">
        <Button size="icon" aria-label={t('workingTime.previousMonth')} title={t('workingTime.previousMonth')} onClick={() => onMonthChange(addMonths(monthStart, -1))}>
          <ChevronLeft className="h-4 w-4" />
        </Button>
        <span className="text-sm font-medium capitalize" aria-live="polite">
          {monthTitle(monthStart, locale)}
        </span>
        <Button size="icon" aria-label={t('workingTime.nextMonth')} title={t('workingTime.nextMonth')} onClick={() => onMonthChange(addMonths(monthStart, 1))}>
          <ChevronRight className="h-4 w-4" />
        </Button>
      </div>
      <table className="w-full table-fixed border-collapse text-sm" aria-label={t('workingTime.grid')}>
        <thead>
          <tr>
            {Array.from({ length: 7 }, (_, i) => (
              <th key={i} scope="col" className="pb-1 text-center text-xs font-medium text-fg-muted" title={weekdayName(i, locale, 'long')}>
                {weekdayName(i, locale, 'short')}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {weeks.map((week, w) => (
            <tr key={w}>
              {week.map((dayMs) => {
                const status = dayStatus(calendar, baseline, dayMs);
                const selected = selection !== null && dayMs >= selection.from && dayMs <= selection.to;
                const inMonth = sameMonth(dayMs, monthStart);
                const date = msToDate(dayMs);
                return (
                  <td key={dayMs} className="p-0.5">
                    <button
                      type="button"
                      className={cn(
                        'flex h-8 w-full items-center justify-center rounded-md border border-border text-sm tabular-nums outline-none transition-colors focus-visible:ring-2 focus-visible:ring-focus',
                        statusClass[status],
                        !inMonth && 'opacity-40',
                        selected && 'ring-2 ring-accent',
                      )}
                      aria-label={fmtLocalDate(date, locale)}
                      aria-pressed={selected}
                      data-status={status}
                      onClick={(e) => onSelect(dayMs, e.shiftKey)}
                    >
                      {new Date(dayMs).getUTCDate()}
                    </button>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
};
