/**
 * Shared renderer of the Task Usage and Resource Usage views: a virtualised table on the
 * left (name, work, optional units and cost) and a timescaled grid of work-per-bucket cells
 * on the right. The grid knows nothing about the document: the caller supplies the rows and
 * a `cellValue` function that is called lazily for the visible rows × visible buckets only,
 * with results memoised here until `version` (or the timescale) changes.
 *
 * Times are "local epoch milliseconds" (wall clock read as UTC), like the Gantt. Zoom levels
 * are the Gantt's, but the pixel layout is independent: every bottom-tier bucket is at least
 * `MIN_CELL_WIDTH` wide so the hours stay readable at the day and hour zooms.
 */
import { FALLBACK_LOCALE, fmtCurrency, fmtPercent, fmtWork, isLocale, type Locale } from '@ovoproject/shared';
import { useVirtualizer } from '@tanstack/react-virtual';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { useCallback, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent, type PointerEvent as ReactPointerEvent, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/cn';
import { DAY_MS, tierCells, type TierCell } from '../../gantt/timescale';
import type { ZoomLevel } from '../../gantt/types';

export const ROW_HEIGHT = 28;
/** Two timescale tiers; the left-hand column header is the same height so the rows align. */
export const HEADER_HEIGHT = ROW_HEIGHT * 2;
export const MIN_CELL_WIDTH = 44;
export const MIN_TABLE_WIDTH = 160;
const INDENT = 16;
export const WORK_WIDTH = 80;
export const UNITS_WIDTH = 64;
export const COST_WIDTH = 100;
const OVERSCAN_BUCKETS = 2;

export type UsageRowKind = 'task' | 'resource' | 'assignment' | 'group';

export interface UsageRow {
  /** Stable key, unique within the row list (e.g. `t:12`, `a:7`). */
  key: string;
  kind: UsageRowKind;
  label: string;
  /** Indent level, 0 = flush left. */
  depth: number;
  /** Task uid for task/assignment rows (Task Usage), resource uid for resource rows. */
  uid: number;
  assignmentUid?: number;
  /** Total work in minutes (the totals column). */
  work: number;
  cost: number;
  /** Assignment units as a percentage (100 = full time); shown when `showUnits`. */
  units?: number;
  expandable: boolean;
  expanded: boolean;
}

/** One bottom-tier bucket with its pixel position. */
export interface UsageBucket extends TierCell {
  x: number;
  width: number;
}

export interface UsageGridProps {
  rows: UsageRow[];
  zoom: ZoomLevel;
  /** Leftmost instant of the timescale. */
  originMs: number;
  /** Rightmost instant of the timescale. */
  endMs: number;
  /** Vertical scroll position shared between the two panes (controlled, like the Gantt). */
  scrollTop: number;
  /** When it changes, the timescale scrolls so this instant is at the left edge. */
  scrollToMs?: number | null;
  onScrollTop: (top: number) => void;
  /** Width of the left pane in pixels; the splitter reports changes through `onTableWidth`. */
  tableWidth: number;
  onTableWidth: (width: number) => void;
  /** BCP 47 tag for the timescale labels, e.g. "lv-LV". */
  localeTag: string;
  weekStartsOn: 0 | 1;
  /** Bumped by the caller whenever the document changed; clears the cell cache. */
  version: number;
  /** Work minutes of `row` in [bucketStartMs, bucketEndMs); called lazily per visible cell. */
  cellValue: (row: UsageRow, bucketStartMs: number, bucketEndMs: number) => number;
  /** True when the cell is over-allocated (drawn in the danger tint). */
  cellOver?: (row: UsageRow, bucketStartMs: number, bucketEndMs: number) => boolean;
  selectedKey: string | null;
  onSelect: (row: UsageRow) => void;
  onToggle: (key: string) => void;
  onOpen?: (row: UsageRow) => void;
  showUnits?: boolean;
  showCost?: boolean;
  currencyCode?: string;
  currencyDigits?: number;
  /** Accessible name of the table pane. */
  ariaLabel: string;
  /** Shown instead of rows when there are none. */
  emptyLabel?: string;
}

export interface UsageLayout {
  buckets: UsageBucket[];
  totalWidth: number;
  top: { x: number; width: number; label: string; shortLabel: string }[];
}

/** Pixel x of an instant, piecewise linear through the bucket layout. */
const xOfMs = (ms: number, buckets: UsageBucket[], totalWidth: number): number => {
  const first = buckets[0];
  const last = buckets[buckets.length - 1];
  if (!first || !last) return 0;
  if (ms <= first.startMs) return 0;
  if (ms >= last.endMs) return totalWidth;
  let lo = 0;
  let hi = buckets.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (buckets[mid]!.endMs <= ms) lo = mid + 1;
    else hi = mid;
  }
  const b = buckets[lo]!;
  return b.x + ((ms - b.startMs) / (b.endMs - b.startMs)) * b.width;
};

export const buildUsageLayout = (zoom: ZoomLevel, originMs: number, endMs: number, weekStartsOn: 0 | 1, localeTag: string): UsageLayout => {
  let x = 0;
  const buckets: UsageBucket[] = tierCells(zoom.bottom, originMs, endMs, weekStartsOn, localeTag).map((c) => {
    const natural = ((c.endMs - c.startMs) / DAY_MS) * zoom.pxPerDay;
    const width = Math.max(MIN_CELL_WIDTH, Math.round(natural));
    const b = { ...c, x, width };
    x += width;
    return b;
  });
  const totalWidth = x;
  const top = tierCells(zoom.top, originMs, endMs, weekStartsOn, localeTag)
    .map((c) => {
      const x0 = xOfMs(c.startMs, buckets, totalWidth);
      const x1 = xOfMs(c.endMs, buckets, totalWidth);
      return { x: x0, width: x1 - x0, label: c.label, shortLabel: c.shortLabel };
    })
    .filter((c) => c.width > 0);
  return { buckets, totalWidth, top };
};

/** Index of the first bucket whose right edge is past `x`. */
const firstBucketAt = (buckets: UsageBucket[], x: number): number => {
  let lo = 0;
  let hi = buckets.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (buckets[mid]!.x + buckets[mid]!.width <= x) lo = mid + 1;
    else hi = mid;
  }
  return lo;
};

const hours = (minutes: number) => ({ minutes, unit: 'h' as const });

const rowKeyOf = (target: EventTarget | null): string | undefined => (target as HTMLElement | null)?.closest<HTMLElement>('[data-key]')?.dataset.key;

export const UsageGrid = (p: UsageGridProps) => {
  const { t, i18n } = useTranslation();
  const locale: Locale = isLocale(i18n.resolvedLanguage) ? i18n.resolvedLanguage : FALLBACK_LOCALE;
  const { rows, zoom, originMs, endMs, scrollTop, onScrollTop, tableWidth, onTableWidth, localeTag, weekStartsOn, version, cellValue, cellOver, selectedKey, onSelect, onToggle, onOpen } = p;
  const showUnits = p.showUnits ?? false;
  const showCost = p.showCost ?? true;
  const currencyCode = p.currencyCode ?? 'EUR';
  const currencyDigits = p.currencyDigits ?? 2;

  const containerRef = useRef<HTMLDivElement>(null);
  const leftRef = useRef<HTMLDivElement>(null);
  const rightRef = useRef<HTMLDivElement>(null);
  const rightHeaderRef = useRef<HTMLDivElement>(null);
  const [scrollLeft, setScrollLeft] = useState(0);
  const [viewportWidth, setViewportWidth] = useState(1200);

  const layout = useMemo(() => buildUsageLayout(zoom, originMs, endMs, weekStartsOn, localeTag), [zoom, originMs, endMs, weekStartsOn, localeTag]);

  // Initial / requested horizontal position (e.g. the project start instead of the earliest task).
  const scrollToMs = p.scrollToMs;
  useEffect(() => {
    if (scrollToMs == null) return;
    const el = rightRef.current;
    if (!el) return;
    const b = layout.buckets.find((x) => x.endMs > scrollToMs) ?? layout.buckets[0];
    if (b) {
      el.scrollLeft = b.x;
      setScrollLeft(b.x);
    }
  }, [scrollToMs, layout]);

  // Cell cache: cleared whenever the document version or the timescale changes. The stamp is
  // stored with the maps so the memo really depends on it.
  const stamp = `${version}|${zoom.id}|${originMs}|${endMs}|${weekStartsOn}`;
  const cache = useMemo(() => ({ stamp, values: new Map<string, number>(), over: new Map<string, boolean>() }), [stamp]);

  const valueOf = useCallback(
    (row: UsageRow, b: UsageBucket): number => {
      const k = `${row.key}:${b.startMs}`;
      let v = cache.values.get(k);
      if (v === undefined) {
        v = cellValue(row, b.startMs, b.endMs);
        cache.values.set(k, v);
      }
      return v;
    },
    [cache, cellValue],
  );
  const overOf = useCallback(
    (row: UsageRow, b: UsageBucket): boolean => {
      if (!cellOver) return false;
      const k = `${row.key}:${b.startMs}`;
      let v = cache.over.get(k);
      if (v === undefined) {
        v = cellOver(row, b.startMs, b.endMs);
        cache.over.set(k, v);
      }
      return v;
    },
    [cache, cellOver],
  );

  const virtualizer = useVirtualizer({ count: rows.length, getScrollElement: () => leftRef.current, estimateSize: () => ROW_HEIGHT, overscan: 20 });

  // Controlled vertical scroll: keep both panes at the shared position.
  useLayoutEffect(() => {
    for (const el of [leftRef.current, rightRef.current]) if (el && Math.abs(el.scrollTop - scrollTop) > 1) el.scrollTop = scrollTop;
  }, [scrollTop]);

  // Width of the right pane, for the visible bucket range.
  useLayoutEffect(() => {
    const el = rightRef.current;
    if (!el) return;
    const measure = () => setViewportWidth(el.clientWidth || 1200);
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const [firstBucket, lastBucket] = useMemo(() => {
    const { buckets } = layout;
    if (!buckets.length) return [0, -1];
    const i0 = Math.max(0, firstBucketAt(buckets, scrollLeft) - OVERSCAN_BUCKETS);
    const i1 = Math.min(buckets.length - 1, firstBucketAt(buckets, scrollLeft + viewportWidth) + OVERSCAN_BUCKETS);
    return [i0, i1];
  }, [layout, scrollLeft, viewportWidth]);
  const visibleBuckets = useMemo(() => layout.buckets.slice(firstBucket, lastBucket + 1), [layout, firstBucket, lastBucket]);
  const visibleTop = useMemo(() => {
    const x0 = scrollLeft - MIN_CELL_WIDTH * OVERSCAN_BUCKETS;
    const x1 = scrollLeft + viewportWidth + MIN_CELL_WIDTH * OVERSCAN_BUCKETS;
    return layout.top.filter((c) => c.x + c.width > x0 && c.x < x1);
  }, [layout, scrollLeft, viewportWidth]);

  const nameWidth = Math.max(80, tableWidth - WORK_WIDTH - (showUnits ? UNITS_WIDTH : 0) - (showCost ? COST_WIDTH : 0));
  const selectedIndex = selectedKey === null ? -1 : rows.findIndex((r) => r.key === selectedKey);

  const moveSelection = (delta: number) => {
    if (!rows.length) return;
    const from = selectedIndex < 0 ? 0 : selectedIndex;
    const next = Math.min(rows.length - 1, Math.max(0, from + delta));
    const row = rows[next];
    if (!row) return;
    onSelect(row);
    virtualizer.scrollToIndex(next);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const current = selectedIndex >= 0 ? rows[selectedIndex] : undefined;
    switch (e.key) {
      case 'ArrowDown':
        e.preventDefault();
        moveSelection(1);
        return;
      case 'ArrowUp':
        e.preventDefault();
        moveSelection(-1);
        return;
      case 'PageDown':
        e.preventDefault();
        moveSelection(20);
        return;
      case 'PageUp':
        e.preventDefault();
        moveSelection(-20);
        return;
      case 'Home':
        e.preventDefault();
        moveSelection(-rows.length);
        return;
      case 'End':
        e.preventDefault();
        moveSelection(rows.length);
        return;
      case 'ArrowRight':
        if (current?.expandable && !current.expanded) {
          e.preventDefault();
          onToggle(current.key);
        }
        return;
      case 'ArrowLeft':
        if (current?.expandable && current.expanded) {
          e.preventDefault();
          onToggle(current.key);
        }
        return;
      case ' ':
        if (current?.expandable) {
          e.preventDefault();
          onToggle(current.key);
        }
        return;
      case 'Enter':
        if (current && onOpen) {
          e.preventDefault();
          onOpen(current);
        }
        return;
      default:
        return;
    }
  };

  const onMouseDown = (e: MouseEvent<HTMLDivElement>) => {
    const key = rowKeyOf(e.target);
    if (key === undefined) return;
    const row = rows.find((r) => r.key === key);
    if (row) onSelect(row);
    if (document.activeElement !== e.currentTarget && !(e.target as HTMLElement).closest('button')) e.currentTarget.focus();
  };

  const onDoubleClick = (e: MouseEvent<HTMLDivElement>) => {
    const key = rowKeyOf(e.target);
    if (key === undefined || (e.target as HTMLElement).closest('button')) return;
    const row = rows.find((r) => r.key === key);
    if (row && onOpen) onOpen(row);
  };

  // Splitter drag and keyboard resize.
  const clampWidth = (w: number) => Math.max(MIN_TABLE_WIDTH, Math.min(w, (containerRef.current?.clientWidth ?? 2000) - MIN_CELL_WIDTH * 2));
  const onSplitterDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    const startX = e.clientX;
    const startWidth = tableWidth;
    const move = (ev: PointerEvent) => onTableWidth(clampWidth(startWidth + ev.clientX - startX));
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };
  const onSplitterKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      e.preventDefault();
      onTableWidth(clampWidth(tableWidth + (e.key === 'ArrowLeft' ? -16 : 16)));
    }
  };

  const rowBg = (row: UsageRow, index: number) =>
    row.key === selectedKey ? 'bg-accent-soft/60 dark:bg-accent-soft/30' : row.kind === 'assignment' ? 'bg-surface text-fg-muted' : index % 2 ? 'bg-surface' : 'bg-bg';

  const items = virtualizer.getVirtualItems();
  const totalHeight = virtualizer.getTotalSize();

  return (
    <div ref={containerRef} className="flex h-full min-w-0 text-[13px]">
      {/* Left pane: table */}
      <div className="flex shrink-0 flex-col" style={{ width: tableWidth }}>
        <div className="flex shrink-0 items-end overflow-hidden border-b bg-surface-2" style={{ height: HEADER_HEIGHT + 1 }}>
          <div className="grid-cell grid-row font-medium text-fg-muted" style={{ width: nameWidth }}>
            {t('usage:column.name')}
          </div>
          <div className="grid-cell grid-row text-right font-medium text-fg-muted" style={{ width: WORK_WIDTH }}>
            {t('usage:column.work')}
          </div>
          {showUnits ? (
            <div className="grid-cell grid-row text-right font-medium text-fg-muted" style={{ width: UNITS_WIDTH }}>
              {t('usage:column.units')}
            </div>
          ) : null}
          {showCost ? (
            <div className="grid-cell grid-row text-right font-medium text-fg-muted" style={{ width: COST_WIDTH }}>
              {t('usage:column.cost')}
            </div>
          ) : null}
        </div>
        <div
          ref={leftRef}
          role="grid"
          aria-label={p.ariaLabel}
          aria-rowcount={rows.length}
          tabIndex={0}
          className="relative flex-1 overflow-auto outline-none [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
          onScroll={(e) => onScrollTop(e.currentTarget.scrollTop)}
          onKeyDown={onKeyDown}
          onMouseDown={onMouseDown}
          onDoubleClick={onDoubleClick}
        >
          {rows.length === 0 && p.emptyLabel ? <div className="p-3 text-fg-muted">{p.emptyLabel}</div> : null}
          <div style={{ height: totalHeight, width: tableWidth, position: 'relative' }}>
            {items.map((item) => {
              const row = rows[item.index]!;
              const isSummaryLike = row.kind === 'group' || (row.kind !== 'assignment' && row.expandable);
              return (
                <div
                  key={row.key}
                  role="row"
                  aria-selected={row.key === selectedKey}
                  aria-expanded={row.expandable ? row.expanded : undefined}
                  data-key={row.key}
                  className={cn('absolute left-0 top-0 flex grid-row', rowBg(row, item.index))}
                  style={{ transform: `translateY(${item.start}px)`, width: tableWidth }}
                >
                  <div role="gridcell" className={cn('grid-cell grid-row flex items-center gap-1', isSummaryLike && 'font-semibold', row.kind === 'assignment' && 'italic')} style={{ width: nameWidth, paddingLeft: 6 + row.depth * INDENT }}>
                    {row.expandable ? (
                      <button
                        type="button"
                        className="flex h-4 w-4 shrink-0 items-center justify-center rounded text-fg-muted hover:bg-border"
                        aria-label={row.expanded ? t('edit.collapse') : t('edit.expand')}
                        onMouseDown={(e) => e.stopPropagation()}
                        onClick={(e) => {
                          e.stopPropagation();
                          onToggle(row.key);
                        }}
                      >
                        {row.expanded ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
                      </button>
                    ) : (
                      <span className="w-4 shrink-0" />
                    )}
                    <span className="truncate">{row.label}</span>
                  </div>
                  <div role="gridcell" className="grid-cell grid-row text-right tabular-nums" style={{ width: WORK_WIDTH }}>
                    {row.work ? fmtWork(hours(row.work), locale) : ''}
                  </div>
                  {showUnits ? (
                    <div role="gridcell" className="grid-cell grid-row text-right tabular-nums" style={{ width: UNITS_WIDTH }}>
                      {row.units !== undefined ? fmtPercent(row.units, locale) : ''}
                    </div>
                  ) : null}
                  {showCost ? (
                    <div role="gridcell" className="grid-cell grid-row text-right tabular-nums" style={{ width: COST_WIDTH }}>
                      {row.cost ? fmtCurrency(row.cost, locale, currencyCode, currencyDigits) : ''}
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Splitter */}
      {/* A focusable, arrow-key adjustable width: `slider` is the role jsx-a11y accepts for that. */}
      <div
        role="slider"
        aria-orientation="vertical"
        aria-label={t('usage:aria.splitter')}
        aria-valuenow={Math.round(tableWidth)}
        aria-valuemin={MIN_TABLE_WIDTH}
        tabIndex={0}
        className="w-1.5 shrink-0 cursor-col-resize bg-border outline-none hover:bg-accent focus-visible:bg-accent"
        onPointerDown={onSplitterDown}
        onKeyDown={onSplitterKey}
      />

      {/* Right pane: timescale and cells */}
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="relative shrink-0 overflow-hidden border-b bg-surface-2" style={{ height: HEADER_HEIGHT + 1 }} aria-label={t('usage:aria.timescale')} role="img">
          <div ref={rightHeaderRef} className="relative" style={{ width: layout.totalWidth, height: HEADER_HEIGHT, transform: `translateX(-${scrollLeft}px)` }}>
            {visibleTop.map((c) => (
              <div key={c.x} className="grid-cell grid-row absolute top-0 font-medium text-fg-muted" style={{ left: c.x, width: c.width }}>
                {c.width >= 72 ? c.label : c.shortLabel}
              </div>
            ))}
            {visibleBuckets.map((b) => (
              <div key={b.startMs} className="grid-cell grid-row absolute text-center text-fg-muted" style={{ left: b.x, width: b.width, top: ROW_HEIGHT }}>
                {b.width >= 40 ? b.label : b.shortLabel}
              </div>
            ))}
          </div>
        </div>
        <div
          ref={rightRef}
          role="grid"
          aria-label={t('usage:aria.details')}
          aria-rowcount={rows.length}
          aria-colcount={layout.buckets.length}
          tabIndex={0}
          className="relative flex-1 overflow-auto outline-none"
          onScroll={(e) => {
            const el = e.currentTarget;
            onScrollTop(el.scrollTop);
            if (el.scrollLeft !== scrollLeft) setScrollLeft(el.scrollLeft);
          }}
          onKeyDown={onKeyDown}
          onMouseDown={onMouseDown}
          onDoubleClick={onDoubleClick}
        >
          <div style={{ height: totalHeight, width: layout.totalWidth, position: 'relative' }}>
            {items.map((item) => {
              const row = rows[item.index]!;
              return (
                <div key={row.key} role="row" aria-selected={row.key === selectedKey} data-key={row.key} className={cn('absolute left-0 top-0 grid-row', rowBg(row, item.index))} style={{ transform: `translateY(${item.start}px)`, width: layout.totalWidth }}>
                  {visibleBuckets.map((b) => {
                    const v = valueOf(row, b);
                    const over = v > 0 && overOf(row, b);
                    return (
                      <div
                        key={b.startMs}
                        role="gridcell"
                        data-over={over ? 'true' : undefined}
                        className={cn('grid-cell grid-row absolute top-0 text-right tabular-nums', over && 'bg-danger/15 font-medium text-danger')}
                        style={{ left: b.x, width: b.width }}
                      >
                        {v > 0.001 ? fmtWork(hours(v), locale) : ''}
                      </div>
                    );
                  })}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};

export default UsageGrid;
