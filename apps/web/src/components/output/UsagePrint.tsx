import { localToMs, type DisplayRow, type ProjectDocument } from '@ovoproject/core';
import { LOCALE_TAGS, fmtCurrency, fmtPercent, fmtWork, type Locale } from '@ovoproject/shared';
import { useEffect, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/cn';
import { DAY_MS, ZOOM_LEVELS, unitStart, zoomById } from '../gantt/timescale';
import type { ZoomLevel } from '../gantt/types';
import {
  USAGE_COST_WIDTH,
  USAGE_HEADER_HEIGHT,
  USAGE_ROW_HEIGHT,
  USAGE_UNITS_WIDTH,
  USAGE_WORK_WIDTH,
  buildResourceUsageRows,
  buildTaskUsageRows,
  buildUsageLayout,
  buildUsageModel,
  groupMembersOf,
  resourceUsageCellOver,
  resourceUsageCellValue,
  taskUsageCellValue,
  type UsageBucket,
  type UsageRow,
} from '../views/usage';
import { PAGE_FOOTER_PX, PAGE_HEADER_PX, pageArea, pageCss, printSpan, type PrintSettings } from './print';
import { PrintPage } from './PrintPage';

const INDENT = 16;
const GAP = 6;
/** Narrowest details strip worth printing next to the table before the timescale is split. */
const MIN_STRIP = 320;
/** Bucket width the coarsest zoom is shrunk to when fitting; room for values like "1,080 h". */
const FIT_CELL_WIDTH = 72;
const QUARTER_DAYS = 91;
const NONE: ReadonlySet<number> = new Set();

export interface UsagePrintProps {
  kind: 'taskUsage' | 'resourceUsage';
  settings: PrintSettings;
  doc: ProjectDocument;
  locale: Locale;
  /** Display rows of the table (filter, sort and group applied). */
  rows: DisplayRow[];
  /** Document version; the usage model is cached per version. */
  version: number;
  zoomId: string;
  weekStartsOn: 0 | 1;
  /** Width of the on-screen table pane; the printed table uses the same column split. */
  tableWidth: number;
  onReady: () => void;
  onProgress?: (done: number, total: number) => void;
}

export interface UsageStrip {
  /** Pixel range of the strip within the full timescale. */
  x0: number;
  x1: number;
  buckets: UsageBucket[];
}

/**
 * Splits the bucket row into page-wide strips at bucket boundaries: the first strip gets
 * `firstWidth` (next to the table), the rest `nextWidth`. A bucket wider than the strip
 * still gets a strip of its own.
 */
export const splitStrips = (
  buckets: UsageBucket[],
  firstWidth: number,
  nextWidth: number,
): UsageStrip[] => {
  const out: UsageStrip[] = [];
  let current: UsageBucket[] = [];
  let limit = firstWidth;
  for (const b of buckets) {
    const start = current[0]?.x ?? b.x;
    if (current.length && b.x + b.width - start > limit) {
      out.push({ x0: start, x1: b.x, buckets: current });
      current = [];
      limit = nextWidth;
    }
    current.push(b);
  }
  if (current.length) {
    const last = current[current.length - 1]!;
    out.push({ x0: current[0]!.x, x1: last.x + last.width, buckets: current });
  }
  return out;
};

/**
 * The finest zoom whose bucket row fits `availablePx`. When even the coarsest does not fit,
 * its quarter buckets are shrunk from the on-screen 137 px to `FIT_CELL_WIDTH`, so the
 * timescale needs fewer strips while the values still fit.
 */
const fitUsageZoom = (
  min: number,
  max: number,
  availablePx: number,
  weekStartsOn: 0 | 1,
  localeTag: string,
): ZoomLevel => {
  for (let i = ZOOM_LEVELS.length - 1; i >= 0; i--) {
    const z = ZOOM_LEVELS[i]!;
    const lay = buildUsageLayout(z, unitStart(min - DAY_MS, z.top, weekStartsOn), max + DAY_MS, weekStartsOn, localeTag);
    if (lay.totalWidth <= availablePx) return z;
  }
  return { ...ZOOM_LEVELS[0]!, pxPerDay: FIT_CELL_WIDTH / QUARTER_DAYS };
};

const hours = (minutes: number) => ({ minutes, unit: 'h' as const });

interface Page {
  index: number;
  chunk: number;
  strip: number;
  rows: UsageRow[];
}

/**
 * Paged print layout of the Task Usage and Resource Usage views: the name / work / units /
 * cost table on the left and the timephased work cells on the right, the timescale split into
 * strips like the Gantt. Every row is printed expanded. Plain HTML (no canvas), so the page is
 * ready as soon as it is mounted.
 */
export const UsagePrint = (p: UsagePrintProps) => {
  const { t } = useTranslation('usage');
  const { settings, doc } = p;
  const area = pageArea(settings);
  const localeTag = LOCALE_TAGS[p.locale];
  const needDetails = settings.content !== 'table';
  const withTable = settings.content !== 'gantt';

  const nameWidth = Math.max(80, p.tableWidth - USAGE_WORK_WIDTH - USAGE_UNITS_WIDTH - USAGE_COST_WIDTH);
  const tableWidth = withTable ? nameWidth + USAGE_WORK_WIDTH + USAGE_UNITS_WIDTH + USAGE_COST_WIDTH : 0;
  const gap = withTable && needDetails ? GAP : 0;
  const scale = settings.fitWidth
    ? Math.min(1, area.width / Math.max(1, tableWidth + gap + (needDetails ? MIN_STRIP : 0)))
    : 1;
  const stripWidth0 = Math.max(200, Math.floor(area.width / scale - tableWidth - gap));
  const stripWidthN = Math.floor(area.width / scale);

  const tasks = useMemo(
    () => p.rows.filter((r): r is Extract<DisplayRow, { kind: 'task' }> => r.kind === 'task').map((r) => r.task).filter((x) => !x.blank),
    [p.rows],
  );
  const taskUids = useMemo(() => new Set(tasks.map((x) => x.uid)), [tasks]);

  const { originMs, endMs, zoom } = useMemo(() => {
    let min = Number.POSITIVE_INFINITY;
    let max = Number.NEGATIVE_INFINITY;
    for (const x of tasks) {
      if (x.start) min = Math.min(min, localToMs(x.start));
      if (x.finish) max = Math.max(max, localToMs(x.finish));
    }
    ({ min, max } = printSpan(min, max, settings, localToMs));
    const base = zoomById(p.zoomId) ?? ZOOM_LEVELS[6]!;
    const z = settings.fitWidth && needDetails ? fitUsageZoom(min, max, stripWidth0, p.weekStartsOn, localeTag) : base;
    return { originMs: unitStart(min - DAY_MS, z.top, p.weekStartsOn), endMs: max + DAY_MS, zoom: z };
  }, [tasks, settings, p.zoomId, p.weekStartsOn, needDetails, stripWidth0, localeTag]);

  const layout = useMemo(() => buildUsageLayout(zoom, originMs, endMs, p.weekStartsOn, localeTag), [zoom, originMs, endMs, p.weekStartsOn, localeTag]);
  const strips = useMemo(
    () => (needDetails ? splitStrips(layout.buckets, stripWidth0, stripWidthN) : [{ x0: 0, x1: 0, buckets: [] }]),
    [layout, needDetails, stripWidth0, stripWidthN],
  );

  const model = useMemo(() => buildUsageModel(doc, p.version, originMs, endMs), [doc, p.version, originMs, endMs]);
  const groupMembers = useMemo(() => groupMembersOf(p.rows), [p.rows]);
  const usageRows = useMemo(
    () => (p.kind === 'taskUsage' ? buildTaskUsageRows(model, p.rows, NONE) : buildResourceUsageRows(model, taskUids, NONE)),
    [p.kind, model, p.rows, taskUids],
  );
  const cellValue = (row: UsageRow, b: UsageBucket) =>
    p.kind === 'taskUsage' ? taskUsageCellValue(model, groupMembers, row, b.startMs, b.endMs) : resourceUsageCellValue(model, row, b.startMs, b.endMs);
  const cellOver = (row: UsageRow, b: UsageBucket) => p.kind === 'resourceUsage' && resourceUsageCellOver(model, row, b.startMs, b.endMs);

  const bodyHeight = (area.height - PAGE_HEADER_PX - PAGE_FOOTER_PX) / scale - USAGE_HEADER_HEIGHT - 1;
  const rowsPerPage = Math.max(1, Math.floor(bodyHeight / USAGE_ROW_HEIGHT));
  const pages = useMemo<Page[]>(() => {
    const chunks: UsageRow[][] = [];
    for (let i = 0; i < usageRows.length; i += rowsPerPage) chunks.push(usageRows.slice(i, i + rowsPerPage));
    if (!chunks.length) chunks.push([]);
    const out: Page[] = [];
    for (let strip = 0; strip < strips.length; strip++)
      chunks.forEach((rows, chunk) => out.push({ index: out.length, chunk, strip, rows }));
    return out;
  }, [usageRows, rowsPerPage, strips.length]);

  useEffect(() => {
    p.onProgress?.(pages.length, pages.length);
    // Let the browser lay the pages out before the print dialog opens.
    const id = requestAnimationFrame(() => p.onReady());
    return () => cancelAnimationFrame(id);
  }, [pages.length]); // eslint-disable-line react-hooks/exhaustive-deps

  const root = document.getElementById('print-root');
  if (!root) return null;
  const currency = doc.project.currencyCode;
  const digits = doc.project.currencyDigits;

  return createPortal(
    <>
      <style>{`${pageCss(settings)} #print-root .print-page { width: ${area.width}px; height: ${area.height}px; }`}</style>
      {pages.map((pg) => {
        const strip = strips[pg.strip]!;
        const sw = strip.x1 - strip.x0;
        const showTable = withTable && pg.strip === 0;
        const top = layout.top.filter((c) => c.x + c.width > strip.x0 && c.x < strip.x1);
        return (
          <PrintPage key={pg.index} title={settings.title} locale={p.locale} page={pg.index + 1} pages={pages.length} scale={scale} width={(showTable ? tableWidth + gap : 0) + sw}>
            {showTable ? (
              <table className="print-table" style={{ width: tableWidth }}>
                <colgroup>
                  <col style={{ width: nameWidth }} />
                  <col style={{ width: USAGE_WORK_WIDTH }} />
                  <col style={{ width: USAGE_UNITS_WIDTH }} />
                  <col style={{ width: USAGE_COST_WIDTH }} />
                </colgroup>
                <thead>
                  <tr style={{ height: USAGE_HEADER_HEIGHT + 1 }}>
                    <th className="print-usage-th">{t('column.name')}</th>
                    <th className="print-usage-th text-right">{t('column.work')}</th>
                    <th className="print-usage-th text-right">{t('column.units')}</th>
                    <th className="print-usage-th text-right">{t('column.cost')}</th>
                  </tr>
                </thead>
                <tbody>
                  {pg.rows.map((row) => {
                    const strong = row.kind === 'group' || (row.kind !== 'assignment' && row.expandable);
                    return (
                      <tr key={row.key} className={cn(strong && 'print-summary', row.kind === 'assignment' && 'print-muted', row.kind === 'group' && 'print-group')} style={{ height: USAGE_ROW_HEIGHT }}>
                        <td style={{ paddingLeft: 6 + row.depth * INDENT }}>{row.label}</td>
                        <td className="text-right">{row.work ? fmtWork(hours(row.work), p.locale) : ''}</td>
                        <td className="text-right">{row.units !== undefined ? fmtPercent(row.units, p.locale) : ''}</td>
                        <td className="text-right">{row.cost ? fmtCurrency(row.cost, p.locale, currency, digits) : ''}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            ) : null}
            {needDetails ? (
              <table className="print-table print-usage" style={{ width: sw, marginLeft: showTable ? gap : 0 }}>
                <colgroup>
                  {strip.buckets.map((b) => (
                    <col key={b.startMs} style={{ width: b.width }} />
                  ))}
                </colgroup>
                <thead>
                  <tr style={{ height: USAGE_ROW_HEIGHT }}>
                    <th colSpan={strip.buckets.length} className="print-usage-top">
                      <div className="print-usage-tier" style={{ width: sw }}>
                        {top.map((c) => {
                          const x = Math.max(c.x, strip.x0) - strip.x0;
                          const w = Math.min(c.x + c.width, strip.x1) - strip.x0 - x;
                          return (
                            <span key={c.x} style={{ left: x, width: w }}>
                              {w >= 72 ? c.label : c.shortLabel}
                            </span>
                          );
                        })}
                      </div>
                    </th>
                  </tr>
                  <tr style={{ height: USAGE_ROW_HEIGHT }}>
                    {strip.buckets.map((b) => (
                      <th key={b.startMs} className="text-center">
                        {b.width >= 60 ? b.label : b.shortLabel}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {pg.rows.map((row) => (
                    <tr key={row.key} className={cn(row.kind === 'assignment' && 'print-muted')} style={{ height: USAGE_ROW_HEIGHT }}>
                      {strip.buckets.map((b) => {
                        const v = cellValue(row, b);
                        const over = v > 0 && cellOver(row, b);
                        return (
                          <td key={b.startMs} className={cn('text-right', over && 'print-over')}>
                            {v > 0.001 ? fmtWork(hours(v), p.locale) : ''}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : null}
          </PrintPage>
        );
      })}
    </>,
    root,
  );
};
