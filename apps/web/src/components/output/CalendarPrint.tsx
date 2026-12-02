import { localToMs, type DisplayRow, type ProjectDocument, type Task } from '@ovoproject/core';
import { LOCALE_TAGS, type Locale } from '@ovoproject/shared';
import { useEffect, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/cn';
import { DAY_MS, unitStart } from '../gantt/timescale';
import {
  CALENDAR_HEADER_H,
  CALENDAR_LANE_H,
  CALENDAR_MORE_H,
  CALENDAR_WEEKDAYS_H,
  CALENDAR_WEEKS,
  calendarDtf,
  monthsBetween,
  packWeek,
  taskDays,
  type DayTask,
} from '../views/calendar';
import { PAGE_FOOTER_PX, PAGE_HEADER_PX, pageArea, pageCss, printSpan, type PrintSettings } from './print';
import { PrintPage } from './PrintPage';

/** Month name line above the weekday header. */
const MONTH_H = 26;

export interface CalendarPrintProps {
  settings: PrintSettings;
  doc: ProjectDocument;
  locale: Locale;
  /** Display rows of the table (filter and sort applied); group headers are skipped. */
  rows: DisplayRow[];
  weekStartsOn: 0 | 1;
  isNonWorkingDay: (dayStartMs: number) => boolean;
  showCritical: boolean;
  /** Midnight of "today" (local epoch ms). */
  todayMs: number;
  onReady: () => void;
  onProgress?: (done: number, total: number) => void;
}

/**
 * Paged print layout of the Calendar view: one page per month of the project (or of the
 * chosen range), the same 6 × 7 grid and lane packing as on screen, bars that do not fit a
 * week row summarised as "+N more". Plain HTML, ready as soon as it is mounted.
 */
export const CalendarPrint = (p: CalendarPrintProps) => {
  const { t } = useTranslation('views');
  const { settings } = p;
  const area = pageArea(settings);
  const localeTag = LOCALE_TAGS[p.locale];
  const gridHeight = area.height - PAGE_HEADER_PX - PAGE_FOOTER_PX - MONTH_H - CALENDAR_WEEKDAYS_H;
  const rowHeight = Math.max(40, Math.floor(gridHeight / CALENDAR_WEEKS));
  const maxLanes = Math.max(1, Math.floor((rowHeight - CALENDAR_HEADER_H - CALENDAR_MORE_H) / CALENDAR_LANE_H));

  const tasks = useMemo(
    () => p.rows.filter((r): r is Extract<DisplayRow, { kind: 'task' }> => r.kind === 'task').map((r) => r.task).filter((x) => !x.blank),
    [p.rows],
  );
  const taskByUid = useMemo(() => new Map<number, Task>(tasks.map((x) => [x.uid, x])), [tasks]);
  const days = useMemo(() => tasks.map(taskDays).filter((d): d is DayTask => !!d), [tasks]);

  const months = useMemo(() => {
    let min = Number.POSITIVE_INFINITY;
    let max = Number.NEGATIVE_INFINITY;
    for (const x of tasks) {
      if (x.start) min = Math.min(min, localToMs(x.start));
      if (x.finish) max = Math.max(max, localToMs(x.finish));
    }
    ({ min, max } = printSpan(min, max, settings, localToMs));
    return monthsBetween(min, max);
  }, [tasks, settings]);

  const monthFmt = useMemo(() => calendarDtf(localeTag, { month: 'long', year: 'numeric' }), [localeTag]);
  const dayFmt = useMemo(() => calendarDtf(localeTag, { day: 'numeric' }), [localeTag]);
  const weekdayFmt = useMemo(() => calendarDtf(localeTag, { weekday: 'short' }), [localeTag]);

  useEffect(() => {
    p.onProgress?.(months.length, months.length);
    const id = requestAnimationFrame(() => p.onReady());
    return () => cancelAnimationFrame(id);
  }, [months.length]); // eslint-disable-line react-hooks/exhaustive-deps

  const root = document.getElementById('print-root');
  if (!root) return null;

  return createPortal(
    <>
      <style>{`${pageCss(settings)} #print-root .print-page { width: ${area.width}px; height: ${area.height}px; }`}</style>
      {months.map((monthMs, index) => {
        const gridStartMs = unitStart(monthMs, 'week', p.weekStartsOn);
        const gridEndMs = gridStartMs + CALENDAR_WEEKS * 7 * DAY_MS;
        const d = new Date(monthMs);
        const monthEndMs = Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1);
        const visible = days.filter((x) => x.finishDay >= gridStartMs && x.startDay < gridEndMs);
        const weeks = Array.from({ length: CALENDAR_WEEKS }, (_, w) => packWeek(gridStartMs + w * 7 * DAY_MS, visible, maxLanes));
        return (
          <PrintPage key={monthMs} title={settings.title} locale={p.locale} page={index + 1} pages={months.length} scale={1} width={area.width}>
            <div className="print-cal" style={{ width: area.width }}>
              <div className="print-cal-month" style={{ height: MONTH_H }}>
                {monthFmt.format(d)}
              </div>
              <div className="print-cal-weekdays" style={{ height: CALENDAR_WEEKDAYS_H }}>
                {Array.from({ length: 7 }, (_, i) => (
                  <div key={i}>{weekdayFmt.format(new Date(gridStartMs + i * DAY_MS))}</div>
                ))}
              </div>
              {weeks.map((week) => (
                <div key={week.weekStartMs} className="print-cal-week" style={{ height: rowHeight }}>
                  {Array.from({ length: 7 }, (_, i) => {
                    const dayMs = week.weekStartMs + i * DAY_MS;
                    const inMonth = dayMs >= monthMs && dayMs < monthEndMs;
                    const hidden = week.hidden[i]!;
                    return (
                      <div
                        key={dayMs}
                        className={cn('print-cal-day', p.isNonWorkingDay(dayMs) && 'print-cal-off', dayMs === p.todayMs && 'print-cal-today')}
                      >
                        <div className={cn('print-cal-num', !inMonth && 'print-cal-other')} style={{ height: CALENDAR_HEADER_H }}>
                          {dayFmt.format(new Date(dayMs))}
                        </div>
                        {hidden.length > 0 ? (
                          <div className="print-cal-more" style={{ height: CALENDAR_MORE_H }}>
                            {t('calendar.more', { count: hidden.length })}
                          </div>
                        ) : null}
                      </div>
                    );
                  })}
                  {week.segments.map((seg) => {
                    if (seg.lane >= maxLanes) return null;
                    const task = taskByUid.get(seg.uid);
                    if (!task) return null;
                    const td = taskDays(task)!;
                    const continuesLeft = td.startDay < week.weekStartMs;
                    const continuesRight = td.finishDay >= week.weekStartMs + 7 * DAY_MS;
                    const critical = p.showCritical && task.critical;
                    const style = {
                      left: `calc(${(seg.from / 7) * 100}% + 2px)`,
                      width: `calc(${((seg.to - seg.from + 1) / 7) * 100}% - 4px)`,
                      top: CALENDAR_HEADER_H + seg.lane * CALENDAR_LANE_H,
                      height: CALENDAR_LANE_H - 2,
                    };
                    if (task.milestone)
                      return (
                        <div key={task.uid} className={cn('print-cal-bar print-cal-milestone', critical && 'print-cal-critical')} style={style}>
                          <span className="print-cal-diamond" aria-hidden="true" />
                          <span className="print-cal-label">{task.name}</span>
                        </div>
                      );
                    if (task.summary)
                      return (
                        <div
                          key={task.uid}
                          className={cn('print-cal-bar print-cal-summary', critical && 'print-cal-critical', !continuesLeft && 'print-cal-cap-l', !continuesRight && 'print-cal-cap-r')}
                          style={style}
                        >
                          <span className="print-cal-label">{task.name}</span>
                        </div>
                      );
                    return (
                      <div
                        key={task.uid}
                        className={cn('print-cal-bar print-cal-task', critical && 'print-cal-critical', continuesLeft && 'print-cal-cont-l', continuesRight && 'print-cal-cont-r')}
                        style={style}
                      >
                        {task.name}
                      </div>
                    );
                  })}
                </div>
              ))}
            </div>
          </PrintPage>
        );
      })}
    </>,
    root,
  );
};
