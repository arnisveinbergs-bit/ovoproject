/**
 * Calendar view, MS Project style: a 6 × 7 month grid with task bars spanning the days
 * between start and finish. Bars are clipped per week row and continue on the next row;
 * within a row they are packed into lanes (greedy) so they never overlap. When a day has
 * more bars than fit, a "+N more" marker opens a popover listing that day's tasks.
 *
 * All times are "local epoch milliseconds" (wall clock read as UTC), so only `Date.UTC`
 * and `getUTC*` are used and `Intl.DateTimeFormat` is pinned to UTC.
 */
import { localToMs, startOfDay, type Task } from '@ovoproject/core';
import { ChevronLeft, ChevronRight, Diamond, X } from 'lucide-react';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type MouseEvent as ReactMouseEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/cn';
import { Button } from '@/ui/button';
import { DAY_MS, unitStart } from '../../gantt/timescale';

export interface CalendarViewProps {
  tasks: Task[];
  /** First day of the shown month (local epoch ms, midnight). */
  monthMs: number;
  onMonthChange: (monthMs: number) => void;
  selectedUid: number | null;
  onSelect: (uid: number) => void;
  onOpenTask: (uid: number) => void;
  localeTag: string;
  weekStartsOn: 0 | 1;
  isNonWorkingDay: (dayStartMs: number) => boolean;
  showCritical: boolean;
  /** Midnight of "today"; defaults to the machine's local date. */
  todayMs?: number;
  className?: string;
}

const WEEKS = 6;
const HEADER_H = 22; // day number line inside a cell
const LANE_H = 20;
const MORE_H = 18;
const WEEKDAYS_H = 28;

interface Segment {
  uid: number;
  /** Day index within the week, 0..6 inclusive. */
  from: number;
  to: number;
  lane: number;
}

interface WeekLayout {
  weekStartMs: number;
  segments: Segment[];
  /** Hidden (overflowing) task uids per day index. */
  hidden: number[][];
}

interface DayTask {
  uid: number;
  startDay: number;
  finishDay: number;
}

const dtf = (localeTag: string, options: Intl.DateTimeFormatOptions): Intl.DateTimeFormat => {
  try {
    return new Intl.DateTimeFormat(localeTag, { ...options, timeZone: 'UTC' });
  } catch {
    return new Intl.DateTimeFormat('en', { ...options, timeZone: 'UTC' });
  }
};

const localToday = (): number => {
  const now = new Date();
  return Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
};

/** First and last calendar day a task occupies; a finish exactly at midnight ends the day before. */
const taskDays = (task: Task): DayTask | null => {
  if (task.blank || !task.start) return null;
  const startMs = localToMs(task.start);
  const finishMs = task.finish ? localToMs(task.finish) : startMs;
  const startDay = startOfDay(startMs);
  let finishDay = startOfDay(finishMs);
  if (finishMs === finishDay && finishMs > startMs) finishDay -= DAY_MS;
  if (finishDay < startDay) finishDay = startDay;
  return { uid: task.uid, startDay, finishDay };
};

/** Greedy lane packing of one week's segments (longest first within the same start). */
const packWeek = (weekStartMs: number, days: DayTask[], maxLanes: number): WeekLayout => {
  const weekEnd = weekStartMs + 7 * DAY_MS;
  const segs: Segment[] = [];
  for (const d of days) {
    if (d.finishDay < weekStartMs || d.startDay >= weekEnd) continue;
    const from = Math.max(0, Math.round((d.startDay - weekStartMs) / DAY_MS));
    const to = Math.min(6, Math.round((d.finishDay - weekStartMs) / DAY_MS));
    segs.push({ uid: d.uid, from, to, lane: -1 });
  }
  segs.sort((a, b) => a.from - b.from || b.to - b.from - (a.to - a.from) || a.uid - b.uid);
  const laneEnd: number[] = [];
  for (const s of segs) {
    let lane = laneEnd.findIndex((end) => end < s.from);
    if (lane === -1) {
      lane = laneEnd.length;
      laneEnd.push(s.to);
    } else laneEnd[lane] = s.to;
    s.lane = lane;
  }
  const hidden: number[][] = Array.from({ length: 7 }, () => []);
  for (const s of segs) {
    if (s.lane < maxLanes) continue;
    for (let d = s.from; d <= s.to; d++) hidden[d]!.push(s.uid);
  }
  return { weekStartMs, segments: segs, hidden };
};

const CalendarView = (props: CalendarViewProps) => {
  const { t } = useTranslation('views');
  const { monthMs, weekStartsOn, localeTag, tasks, showCritical, selectedUid, onSelect, onOpenTask, onMonthChange, isNonWorkingDay } = props;
  const todayMs = props.todayMs ?? localToday();
  const rootRef = useRef<HTMLDivElement>(null);
  const [rowHeight, setRowHeight] = useState(120);
  const [popover, setPopover] = useState<{ dayMs: number; week: number; day: number } | null>(null);

  const gridStartMs = useMemo(() => unitStart(monthMs, 'week', weekStartsOn), [monthMs, weekStartsOn]);
  const gridEndMs = gridStartMs + WEEKS * 7 * DAY_MS;
  const monthEndMs = useMemo(() => {
    const d = new Date(monthMs);
    return Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1);
  }, [monthMs]);

  const monthLabel = useMemo(() => dtf(localeTag, { month: 'long', year: 'numeric' }).format(new Date(monthMs)), [localeTag, monthMs]);
  const weekdayLabels = useMemo(() => {
    const f = dtf(localeTag, { weekday: 'short' });
    return Array.from({ length: 7 }, (_, i) => f.format(new Date(gridStartMs + i * DAY_MS)));
  }, [localeTag, gridStartMs]);
  const dayFmt = useMemo(() => dtf(localeTag, { day: 'numeric' }), [localeTag]);
  const longDayFmt = useMemo(() => dtf(localeTag, { weekday: 'long', day: 'numeric', month: 'long' }), [localeTag]);

  const taskByUid = useMemo(() => {
    const m = new Map<number, Task>();
    for (const task of tasks) m.set(task.uid, task);
    return m;
  }, [tasks]);

  // Only tasks touching the visible grid take part in the layout.
  const visibleDays = useMemo(() => {
    const out: DayTask[] = [];
    for (const task of tasks) {
      const d = taskDays(task);
      if (d && d.finishDay >= gridStartMs && d.startDay < gridEndMs) out.push(d);
    }
    return out;
  }, [tasks, gridStartMs, gridEndMs]);

  const maxLanes = Math.max(1, Math.floor((rowHeight - HEADER_H - MORE_H) / LANE_H));
  const weeks = useMemo(
    () => Array.from({ length: WEEKS }, (_, w) => packWeek(gridStartMs + w * 7 * DAY_MS, visibleDays, maxLanes)),
    [gridStartMs, visibleDays, maxLanes],
  );

  // Measure the grid height so the lane count follows the window size.
  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const measure = () => {
      const grid = root.querySelector<HTMLElement>('[data-grid]');
      if (grid) setRowHeight(Math.max(60, grid.clientHeight / WEEKS));
    };
    measure();
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', measure);
      return () => window.removeEventListener('resize', measure);
    }
    const ro = new ResizeObserver(measure);
    ro.observe(root);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    setPopover(null);
  }, [monthMs]);

  useEffect(() => {
    if (!popover) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPopover(null);
    };
    const onDown = (e: PointerEvent) => {
      const el = e.target as HTMLElement | null;
      if (!el?.closest('[data-popover]')) setPopover(null);
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('pointerdown', onDown);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('pointerdown', onDown);
    };
  }, [popover]);

  const shiftMonth = useCallback(
    (delta: number) => {
      const d = new Date(monthMs);
      onMonthChange(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + delta, 1));
    },
    [monthMs, onMonthChange],
  );
  const goToday = useCallback(() => {
    const d = new Date(todayMs);
    onMonthChange(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1));
  }, [todayMs, onMonthChange]);

  const renderBar = (task: Task, seg: Segment, continuesLeft: boolean, continuesRight: boolean) => {
    const critical = showCritical && task.critical;
    const selected = selectedUid === task.uid;
    const left = `calc(${(seg.from / 7) * 100}% + 2px)`;
    const width = `calc(${((seg.to - seg.from + 1) / 7) * 100}% - 4px)`;
    const top = HEADER_H + seg.lane * LANE_H;
    const common = {
      type: 'button' as const,
      title: task.name,
      'aria-pressed': selected,
      onClick: (e: ReactMouseEvent) => {
        e.stopPropagation();
        onSelect(task.uid);
      },
      onDoubleClick: (e: ReactMouseEvent) => {
        e.stopPropagation();
        onOpenTask(task.uid);
      },
    };
    if (task.milestone) {
      return (
        <button
          key={task.uid}
          {...common}
          className={cn(
            'absolute flex items-center gap-1 truncate rounded px-1 text-left text-[11px] leading-[18px] text-fg hover:bg-surface-2',
            selected && 'ring-2 ring-accent',
          )}
          style={{ left, width, top, height: LANE_H - 2 }}
        >
          <Diamond className={cn('h-3 w-3 shrink-0 fill-current', critical ? 'text-danger' : 'text-fg')} aria-hidden="true" />
          <span className="truncate">{task.name}</span>
        </button>
      );
    }
    if (task.summary) {
      return (
        <button
          key={task.uid}
          {...common}
          className={cn('absolute rounded-sm text-left text-[10px] leading-[12px] text-fg-muted hover:bg-surface-2', selected && 'ring-2 ring-accent')}
          style={{ left, width, top, height: LANE_H - 2 }}
        >
          <span
            className={cn('block h-[6px] border-t-[4px]', critical ? 'border-danger' : 'border-fg', !continuesLeft && 'border-l-[3px]', !continuesRight && 'border-r-[3px]')}
            aria-hidden="true"
          />
          <span className="block truncate px-1">{task.name}</span>
        </button>
      );
    }
    return (
      <button
        key={task.uid}
        {...common}
        className={cn(
          'absolute truncate px-1.5 text-left text-[11px] leading-[18px] text-accent-fg hover:opacity-90',
          critical ? 'bg-danger' : 'bg-accent',
          continuesLeft ? 'rounded-l-none' : 'rounded-l',
          continuesRight ? 'rounded-r-none' : 'rounded-r',
          selected && 'ring-2 ring-offset-1 ring-accent ring-offset-surface',
        )}
        style={{ left, width, top, height: LANE_H - 2 }}
      >
        {task.name}
      </button>
    );
  };

  const popoverTasks = popover ? weeks[popover.week]!.segments.filter((s) => s.from <= popover.day && s.to >= popover.day).map((s) => taskByUid.get(s.uid)).filter((x): x is Task => !!x) : [];

  return (
    <div ref={rootRef} className={cn('flex h-full w-full flex-col overflow-hidden bg-surface select-none', props.className)}>
      <div className="flex shrink-0 items-center gap-2 border-b border-border px-3 py-2">
        <Button size="icon" variant="ghost" aria-label={t('calendar.previousMonth')} title={t('calendar.previousMonth')} onClick={() => shiftMonth(-1)}>
          <ChevronLeft className="h-4 w-4" aria-hidden="true" />
        </Button>
        <Button size="icon" variant="ghost" aria-label={t('calendar.nextMonth')} title={t('calendar.nextMonth')} onClick={() => shiftMonth(1)}>
          <ChevronRight className="h-4 w-4" aria-hidden="true" />
        </Button>
        <Button size="sm" variant="outline" onClick={goToday}>
          {t('calendar.today')}
        </Button>
        <h2 className="ml-2 text-base font-semibold capitalize text-fg">{monthLabel}</h2>
      </div>
      <div className="grid shrink-0 grid-cols-7 border-b border-border" style={{ height: WEEKDAYS_H }}>
        {weekdayLabels.map((label, i) => (
          <div key={i} className="flex items-center justify-center text-xs font-medium text-fg-muted capitalize">
            {label}
          </div>
        ))}
      </div>
      <div data-grid className="relative grid min-h-0 flex-1" style={{ gridTemplateRows: `repeat(${WEEKS}, minmax(0, 1fr))` }}>
        {weeks.map((week, w) => (
          <div key={week.weekStartMs} className="relative grid grid-cols-7 border-b border-border last:border-b-0">
            {Array.from({ length: 7 }, (_, d) => {
              const dayMs = week.weekStartMs + d * DAY_MS;
              const inMonth = dayMs >= monthMs && dayMs < monthEndMs;
              const isToday = dayMs === todayMs;
              const hidden = week.hidden[d]!;
              return (
                <div
                  key={dayMs}
                  className={cn('relative border-r border-border last:border-r-0', isNonWorkingDay(dayMs) ? 'bg-surface-2/70' : 'bg-surface', isToday && 'ring-2 ring-inset ring-accent')}
                >
                  <div className={cn('px-1.5 text-right text-xs leading-[22px] tabular-nums', inMonth ? 'text-fg' : 'text-fg-subtle', isToday && 'font-semibold text-accent')}>
                    {dayFmt.format(new Date(dayMs))}
                  </div>
                  {hidden.length > 0 ? (
                    <button
                      type="button"
                      className="absolute right-1 bottom-0.5 left-1 truncate rounded px-1 text-left text-[11px] leading-4 text-fg-muted hover:bg-surface-2"
                      onClick={(e) => {
                        e.stopPropagation();
                        setPopover({ dayMs, week: w, day: d });
                      }}
                    >
                      {t('calendar.more', { count: hidden.length })}
                    </button>
                  ) : null}
                </div>
              );
            })}
            {week.segments.map((seg) => {
              if (seg.lane >= maxLanes) return null;
              const task = taskByUid.get(seg.uid);
              if (!task) return null;
              const days = taskDays(task)!;
              const continuesLeft = days.startDay < week.weekStartMs;
              const continuesRight = days.finishDay >= week.weekStartMs + 7 * DAY_MS;
              return renderBar(task, seg, continuesLeft, continuesRight);
            })}
          </div>
        ))}
        {popover ? (
          <div
            data-popover
            role="dialog"
            aria-label={t('calendar.dayTasks', { date: longDayFmt.format(new Date(popover.dayMs)) })}
            className="absolute z-20 w-56 rounded-md border border-border bg-surface p-2 text-xs shadow-panel"
            style={{
              top: `calc(${((popover.week + 1) / WEEKS) * 100}% - ${MORE_H}px)`,
              ...(popover.day >= 4 ? { right: `calc(${((6 - popover.day) / 7) * 100}% + 4px)` } : { left: `calc(${(popover.day / 7) * 100}% + 4px)` }),
            }}
          >
            <div className="mb-1 flex items-center justify-between gap-2">
              <span className="truncate font-medium text-fg capitalize">{longDayFmt.format(new Date(popover.dayMs))}</span>
              <Button size="icon" variant="ghost" className="h-6 w-6" aria-label={t('common:action.close')} onClick={() => setPopover(null)}>
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </Button>
            </div>
            <ul className="max-h-60 overflow-auto">
              {popoverTasks.map((task) => (
                <li key={task.uid}>
                  <button
                    type="button"
                    className={cn('flex w-full items-center gap-1.5 truncate rounded px-1 py-0.5 text-left hover:bg-surface-2', selectedUid === task.uid && 'bg-accent-soft')}
                    onClick={() => onSelect(task.uid)}
                    onDoubleClick={() => {
                      setPopover(null);
                      onOpenTask(task.uid);
                    }}
                  >
                    <span className={cn('h-2 w-2 shrink-0 rounded-sm', showCritical && task.critical ? 'bg-danger' : task.summary ? 'bg-fg' : 'bg-accent', task.milestone && 'rotate-45')} aria-hidden="true" />
                    <span className="truncate">{task.name}</span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </div>
    </div>
  );
};

export default CalendarView;
