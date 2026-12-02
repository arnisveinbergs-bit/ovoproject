/**
 * Timeline, MS Project style: a horizontal band with a month scale on top, a bar for the
 * whole project span, the pinned tasks stacked in non-overlapping lanes (milestones as
 * diamonds with the label underneath) and a today line. The band scales to the width of
 * its container (ResizeObserver), so there is never a horizontal scrollbar.
 *
 * Times are "local epoch milliseconds" (wall clock read as UTC). The SVG uses the theme's
 * Tailwind colour utilities (`fill-accent`, `stroke-border`, …) so it follows dark mode.
 */
import { localToMs, type Task } from '@ovoproject/core';
import { useCallback, useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent as ReactMouseEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/cn';
import { DAY_MS, formatMs, tierCells } from '../../gantt/timescale';

export interface TimelineViewProps {
  /** The tasks to show (pinned ones, or the level-1 summaries when nothing is pinned). */
  tasks: Task[];
  projectStartMs: number;
  projectFinishMs: number;
  todayMs: number;
  localeTag: string;
  selectedUid: number | null;
  onSelect: (uid: number) => void;
  onOpenTask: (uid: number) => void;
  /** When given, hovering a bar shows a "×" that removes the task from the timeline. */
  onRemove?: (uid: number) => void;
  showCritical?: boolean;
  className?: string;
  /** Fixed width in pixels (printing); the band measures its container when absent. */
  width?: number;
  /** No hover card, focus handling or remove button (printing). */
  static?: boolean;
}

const PAD_X = 12;
const SCALE_H = 24;
const PROJECT_H = 26;
const LANE_H = 36;
const BAR_H = 20;
const DIAMOND = 7;
const MIN_BAR_W = 4;
const CHAR_W = 6.4;
const LABEL_PAD = 8;

interface Item {
  task: Task;
  startMs: number;
  finishMs: number;
  milestone: boolean;
}

interface Placed extends Item {
  x1: number;
  x2: number;
  /** Horizontal extent incl. the label, used for lane packing. */
  ex1: number;
  ex2: number;
  lane: number;
}

const estimateTextWidth = (s: string) => s.length * CHAR_W;

const toItem = (task: Task): Item | null => {
  if (task.blank || !task.start) return null;
  const startMs = localToMs(task.start);
  const finishMs = task.finish ? localToMs(task.finish) : startMs;
  return { task, startMs, finishMs: Math.max(startMs, finishMs), milestone: task.milestone || finishMs <= startMs };
};

const TimelineView = (props: TimelineViewProps) => {
  const { t } = useTranslation('views');
  const { tasks, projectStartMs, projectFinishMs, todayMs, localeTag, selectedUid, onSelect, onOpenTask, onRemove, showCritical, width: fixedWidth } = props;
  const rootRef = useRef<HTMLDivElement>(null);
  const clipId = useId();
  const [measured, setMeasured] = useState(800);
  const width = props.width ?? measured;
  const [hover, setHover] = useState<{ uid: number; x: number; y: number } | null>(null);
  const isStatic = props.static ?? false;

  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!root || fixedWidth !== undefined) return;
    const setWidth = setMeasured;
    const measure = () => setWidth(Math.max(200, root.clientWidth));
    measure();
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', measure);
      return () => window.removeEventListener('resize', measure);
    }
    const ro = new ResizeObserver(measure);
    ro.observe(root);
    return () => ro.disconnect();
  }, [fixedWidth]);

  const items = useMemo(() => tasks.map(toItem).filter((x): x is Item => !!x), [tasks]);

  // Visible span: the project plus anything pinned outside it, padded a little.
  const { spanStart, spanEnd } = useMemo(() => {
    let lo = Math.min(projectStartMs, projectFinishMs);
    let hi = Math.max(projectStartMs, projectFinishMs);
    for (const it of items) {
      lo = Math.min(lo, it.startMs);
      hi = Math.max(hi, it.finishMs);
    }
    if (hi - lo < DAY_MS) hi = lo + DAY_MS;
    const pad = Math.max(DAY_MS, (hi - lo) * 0.03);
    return { spanStart: lo - pad, spanEnd: hi + pad };
  }, [items, projectStartMs, projectFinishMs]);

  const innerW = Math.max(1, width - PAD_X * 2);
  const xOf = useCallback((ms: number) => PAD_X + ((ms - spanStart) / (spanEnd - spanStart)) * innerW, [spanStart, spanEnd, innerW]);

  const placed = useMemo((): Placed[] => {
    const out: Placed[] = items.map((it) => {
      const x1 = xOf(it.startMs);
      const x2 = it.milestone ? x1 : Math.max(x1 + MIN_BAR_W, xOf(it.finishMs));
      const labelW = estimateTextWidth(it.task.name);
      const ex1 = it.milestone ? x1 - Math.max(DIAMOND, labelW / 2) : x1;
      const ex2 = it.milestone ? x1 + Math.max(DIAMOND, labelW / 2) : Math.max(x2, x1 + Math.min(labelW + LABEL_PAD, x2 - x1));
      return { ...it, x1, x2, ex1, ex2, lane: 0 };
    });
    out.sort((a, b) => a.ex1 - b.ex1 || b.ex2 - b.ex1 - (a.ex2 - a.ex1));
    const laneEnd: number[] = [];
    for (const p of out) {
      let lane = laneEnd.findIndex((end) => end + LABEL_PAD <= p.ex1);
      if (lane === -1) {
        lane = laneEnd.length;
        laneEnd.push(p.ex2);
      } else laneEnd[lane] = p.ex2;
      p.lane = lane;
    }
    return out;
  }, [items, xOf]);

  const lanes = placed.reduce((m, p) => Math.max(m, p.lane + 1), 0);
  const lanesTop = SCALE_H + PROJECT_H;
  const height = lanesTop + Math.max(1, lanes) * LANE_H + 8;

  const months = useMemo(() => tierCells('month', spanStart, spanEnd, 1, localeTag), [spanStart, spanEnd, localeTag]);

  const onMove = (e: ReactMouseEvent, uid: number) => {
    const root = rootRef.current;
    if (!root) return;
    const r = root.getBoundingClientRect();
    setHover({ uid, x: e.clientX - r.left, y: e.clientY - r.top });
  };
  const onKey = (e: ReactKeyboardEvent, uid: number) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      onOpenTask(uid);
    } else if (e.key === ' ') {
      e.preventDefault();
      onSelect(uid);
    } else if ((e.key === 'Delete' || e.key === 'Backspace') && onRemove) {
      e.preventDefault();
      onRemove(uid);
    }
  };

  const hovered = hover ? placed.find((p) => p.task.uid === hover.uid) : undefined;
  const todayX = xOf(todayMs);
  const projectX1 = xOf(Math.min(projectStartMs, projectFinishMs));
  const projectX2 = Math.max(projectX1 + MIN_BAR_W, xOf(Math.max(projectStartMs, projectFinishMs)));
  const projectLabel = t('timeline.project', { start: formatMs(projectStartMs, localeTag), finish: formatMs(projectFinishMs, localeTag) });

  return (
    <div ref={rootRef} className={cn('relative w-full overflow-x-hidden overflow-y-auto bg-surface select-none', props.className)}>
      <svg width={width} height={height} className="block" role="img" aria-label={t('timeline.title')}>
        {/* Month scale */}
        {months.map((c) => {
          const x1 = Math.max(PAD_X, xOf(c.startMs));
          const x2 = Math.min(width - PAD_X, xOf(c.endMs));
          const avail = x2 - x1 - 6;
          const label = estimateTextWidth(c.label) <= avail ? c.label : estimateTextWidth(c.shortLabel) <= avail ? c.shortLabel : '';
          return (
            <g key={c.startMs}>
              <line x1={x1} y1={0} x2={x1} y2={SCALE_H} className="stroke-border" />
              {label ? (
                <text x={(x1 + x2) / 2} y={SCALE_H / 2} textAnchor="middle" dominantBaseline="central" className="fill-fg-muted text-[11px]">
                  {label}
                </text>
              ) : null}
            </g>
          );
        })}
        <line x1={PAD_X} y1={SCALE_H} x2={width - PAD_X} y2={SCALE_H} className="stroke-border" />

        {/* Project span */}
        <g>
          <title>{projectLabel}</title>
          <rect x={projectX1} y={SCALE_H + 8} width={projectX2 - projectX1} height={PROJECT_H - 16} rx={3} className="fill-fg-muted/30" />
          <text x={projectX1} y={SCALE_H + PROJECT_H / 2} dx={-4} textAnchor="end" dominantBaseline="central" className="fill-fg-muted text-[10px]">
            {formatMs(projectStartMs, localeTag)}
          </text>
          <text x={projectX2} y={SCALE_H + PROJECT_H / 2} dx={4} textAnchor="start" dominantBaseline="central" className="fill-fg-muted text-[10px]">
            {formatMs(projectFinishMs, localeTag)}
          </text>
        </g>

        {/* Lane guide */}
        <line x1={PAD_X} y1={lanesTop} x2={width - PAD_X} y2={lanesTop} className="stroke-border" />

        {/* Tasks */}
        {placed.map((p) => {
          const y = lanesTop + p.lane * LANE_H;
          const selected = selectedUid === p.task.uid;
          const critical = !!showCritical && p.task.critical;
          const fill = critical ? 'fill-danger' : p.task.summary ? 'fill-fg' : 'fill-accent';
          const isHover = hover?.uid === p.task.uid;
          const removeX = p.milestone ? p.x1 + DIAMOND + 2 : p.x2 - 2;
          return (
            <g
              key={p.task.uid}
              role={isStatic ? undefined : 'button'}
              tabIndex={isStatic ? undefined : 0}
              aria-label={p.task.name}
              aria-pressed={isStatic ? undefined : selected}
              className={isStatic ? undefined : 'cursor-pointer outline-none'}
              onClick={(e) => {
                e.stopPropagation();
                onSelect(p.task.uid);
              }}
              onDoubleClick={(e) => {
                e.stopPropagation();
                onOpenTask(p.task.uid);
              }}
              onKeyDown={(e) => onKey(e, p.task.uid)}
              onMouseEnter={(e) => onMove(e, p.task.uid)}
              onMouseMove={(e) => onMove(e, p.task.uid)}
              onMouseLeave={() => setHover(null)}
              onFocus={() => setHover({ uid: p.task.uid, x: p.x1, y })}
              onBlur={() => setHover(null)}
            >
              {p.milestone ? (
                <>
                  <polygon
                    points={`${p.x1},${y + 14 - DIAMOND} ${p.x1 + DIAMOND},${y + 14} ${p.x1},${y + 14 + DIAMOND} ${p.x1 - DIAMOND},${y + 14}`}
                    className={cn(fill, selected && 'stroke-accent stroke-2')}
                  />
                  <text x={p.x1} y={y + 14 + DIAMOND + 4} textAnchor="middle" dominantBaseline="hanging" className="fill-fg text-[11px]">
                    {p.task.name}
                  </text>
                </>
              ) : (
                <>
                  <rect
                    x={p.x1}
                    y={y + (LANE_H - BAR_H) / 2}
                    width={p.x2 - p.x1}
                    height={BAR_H}
                    rx={p.task.summary ? 2 : 4}
                    className={fill}
                  />
                  {selected ? (
                    <rect x={p.x1 - 2} y={y + (LANE_H - BAR_H) / 2 - 2} width={p.x2 - p.x1 + 4} height={BAR_H + 4} rx={5} className="fill-none stroke-accent stroke-2" />
                  ) : null}
                  {p.task.percentComplete > 0 ? (
                    <rect
                      x={p.x1}
                      y={y + LANE_H / 2 - 2}
                      width={((p.x2 - p.x1) * Math.min(100, p.task.percentComplete)) / 100}
                      height={4}
                      className="fill-fg/60"
                    />
                  ) : null}
                  {p.x2 - p.x1 >= 24 ? (
                    <>
                      <clipPath id={`${clipId}-${p.task.uid}`}>
                        <rect x={p.x1} y={y} width={Math.max(0, p.x2 - p.x1 - 4)} height={LANE_H} />
                      </clipPath>
                      <text
                        x={p.x1 + 6}
                        y={y + LANE_H / 2}
                        dominantBaseline="central"
                        className={cn('pointer-events-none text-[11px] font-medium', p.task.summary ? 'fill-surface' : 'fill-accent-fg')}
                        clipPath={`url(#${clipId}-${p.task.uid})`}
                      >
                        {p.task.name}
                      </text>
                    </>
                  ) : (
                    <text x={p.x2 + 4} y={y + LANE_H / 2} dominantBaseline="central" className="pointer-events-none fill-fg text-[11px]">
                      {p.task.name}
                    </text>
                  )}
                </>
              )}
              {onRemove && !isStatic && (isHover || selected) ? (
                <g
                  role="button"
                  tabIndex={-1}
                  aria-label={t('timeline.remove', { name: p.task.name })}
                  className="cursor-pointer"
                  onClick={(e) => {
                    e.stopPropagation();
                    onRemove(p.task.uid);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      e.stopPropagation();
                      onRemove(p.task.uid);
                    }
                  }}
                >
                  <title>{t('timeline.remove', { name: p.task.name })}</title>
                  <circle cx={removeX} cy={y + 6} r={7} className="fill-surface stroke-border" />
                  <text x={removeX} y={y + 6} textAnchor="middle" dominantBaseline="central" className="fill-fg-muted text-[11px]">
                    ×
                  </text>
                </g>
              ) : null}
            </g>
          );
        })}

        {/* Today */}
        {todayMs >= spanStart && todayMs <= spanEnd ? (
          <g>
            <title>{t('timeline.today')}</title>
            <line data-today="" x1={todayX} y1={SCALE_H} x2={todayX} y2={height} strokeDasharray="4 3" className="stroke-success stroke-[1.5]" />
            <text x={todayX} y={SCALE_H + 2} textAnchor="middle" dominantBaseline="hanging" className="fill-success text-[9px] font-medium">
              {t('timeline.today')}
            </text>
          </g>
        ) : null}
      </svg>
      {placed.length === 0 ? <div className="pointer-events-none absolute inset-0 flex items-center justify-center text-sm text-fg-muted">{t('timeline.empty')}</div> : null}
      {hovered && hover && !isStatic ? (
        <div
          className="pointer-events-none absolute z-10 max-w-xs rounded-md border border-border bg-surface px-2 py-1 text-xs text-fg shadow-panel"
          style={{ left: Math.min(hover.x + 12, Math.max(0, width - 200)), top: hover.y + 14 }}
        >
          <div className="truncate font-medium">{hovered.task.name}</div>
          <div className="text-fg-muted">
            {t('tasks:column.start')}: {formatMs(hovered.startMs, localeTag)}
          </div>
          {!hovered.milestone ? (
            <div className="text-fg-muted">
              {t('tasks:column.finish')}: {formatMs(hovered.finishMs, localeTag)}
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
};

export default TimelineView;
