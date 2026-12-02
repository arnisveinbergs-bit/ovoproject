import {
  localToMs,
  type DisplayRow,
  type ProjectDocument,
  type TaskFormat,
} from '@ovoproject/core';
import { LOCALE_TAGS, type Locale } from '@ovoproject/shared';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { cellTextContext, taskCellText } from '@/app/cell-text';
import { fieldLabel } from '@/app/field-labels';
import { columnFor } from '@/app/table-columns';
import { cn } from '@/lib/cn';
import { ROW_HEIGHT } from '../TaskTable';
import { DAY_MS, ZOOM_LEVELS, fitZoom, unitStart, zoomById } from '../gantt/timescale';
import type { GanttCalendarInfo, GanttLink, GanttRow, ZoomLevel } from '../gantt/types';
import { GanttSnapshot, type SnapshotResult } from './GanttSnapshot';
import { PAGE_FOOTER_PX, PAGE_HEADER_PX, pageArea, pageCss, printSpan, type PrintSettings } from './print';
import { PrintPage } from './PrintPage';

const HEADER_HEIGHT = ROW_HEIGHT + 1;
/** Narrowest Gantt strip worth printing next to the table before the timescale is split across pages. */
const MIN_GANTT_STRIP = 320;
/**
 * Pending snapshots mounted at the same time. Every mounted chart draws on each animation
 * frame, so mounting all pages at once made a 70-page plan take minutes; a couple at a time
 * keeps the frames short and the whole run takes seconds.
 */
const SNAPSHOTS_AT_ONCE = 8;

export interface GanttPrintProps {
  settings: PrintSettings;
  doc: ProjectDocument;
  locale: Locale;
  rows: DisplayRow[];
  ganttRows: GanttRow[];
  links: GanttLink[];
  columns: { field: string; width: number }[];
  baselineIndex: number;
  zoomId: string;
  calendar: GanttCalendarInfo;
  barStyles: Parameters<typeof GanttSnapshot>[0]['barStyles'];
  taskFormats: Record<string, TaskFormat>;
  showCritical: boolean;
  showBaseline: boolean;
  showSlack: boolean;
  todayMs: number | null;
  projectStartMs: number | null;
  projectFinishMs: number | null;
  weekStartsOn: 0 | 1;
  /** Called once every page has its Gantt image. */
  onReady: () => void;
  onProgress?: (done: number, total: number) => void;
}

interface Chunk {
  rows: DisplayRow[];
  ganttRows: GanttRow[];
  firstRow: number;
}

interface Page extends Chunk {
  index: number;
  /** Row chunk (pages down) and timescale strip (pages across), like MS Project. */
  chunk: number;
  strip: number;
}

/**
 * Paged print layout of the Gantt views, rendered into `#print-root`: a header line, the
 * table columns on the left and a snapshot of the Gantt (same renderer as on screen) on the right. "Fit to width"
 * shrinks only as far as the table plus a readable Gantt strip needs; a wider timescale is
 * split into strips, so a page is never scaled into illegibility. Hidden on screen, the only
 * thing visible when printing.
 */
export const GanttPrint = (p: GanttPrintProps) => {
  const { settings } = p;
  const area = pageArea(settings);
  const ctx = useMemo(
    () => cellTextContext(p.doc, p.locale, p.baselineIndex),
    [p.doc, p.locale, p.baselineIndex],
  );
  const columns = useMemo(
    () =>
      p.columns
        .map((c) => ({ ...c, col: columnFor(c.field, c.width) }))
        .filter((c) => c.col && c.field !== 'indicators'),
    [p.columns],
  );
  const needGantt = settings.content !== 'table';
  const tableWidth = settings.content === 'gantt' ? 0 : columns.reduce((w, c) => w + c.width, 0);
  const gap = tableWidth && needGantt ? 6 : 0;

  const scale = settings.fitWidth
    ? Math.min(1, area.width / Math.max(1, tableWidth + gap + (needGantt ? MIN_GANTT_STRIP : 0)))
    : 1;
  const stripWidth0 = Math.max(200, Math.floor(area.width / scale - tableWidth - gap));
  const stripWidthN = Math.floor(area.width / scale);

  // Timescale: whole project or the chosen range; with "fit" the coarsest zoom that fits one strip.
  const { originMs, endMs, zoom } = useMemo(() => {
    let min = Number.POSITIVE_INFINITY;
    let max = Number.NEGATIVE_INFINITY;
    for (const r of p.ganttRows) {
      if (r.startMs !== null) min = Math.min(min, r.startMs);
      if (r.finishMs !== null) max = Math.max(max, r.finishMs);
      if (r.baselineStartMs) min = Math.min(min, r.baselineStartMs);
      if (r.baselineFinishMs) max = Math.max(max, r.baselineFinishMs);
    }
    ({ min, max } = printSpan(min, max, settings, localToMs));
    const base = zoomById(p.zoomId) ?? ZOOM_LEVELS[6]!;
    const z: ZoomLevel =
      settings.fitWidth && needGantt ? fitZoom(max - min + 2 * DAY_MS, stripWidth0) : base;
    return {
      originMs: unitStart(min - DAY_MS, z.top, p.weekStartsOn),
      endMs: max + DAY_MS,
      zoom: z,
    };
  }, [p.ganttRows, p.zoomId, p.weekStartsOn, settings, needGantt, stripWidth0]);

  const ganttWidth = needGantt
    ? Math.min(16000, Math.ceil(((endMs - originMs) / DAY_MS) * zoom.pxPerDay) + 2)
    : 0;
  const strips =
    ganttWidth <= stripWidth0 ? 1 : 1 + Math.ceil((ganttWidth - stripWidth0) / stripWidthN);
  const stripOffset = (s: number) => (s === 0 ? 0 : stripWidth0 + (s - 1) * stripWidthN);
  const stripWidth = (s: number) =>
    Math.max(0, Math.min(s === 0 ? stripWidth0 : stripWidthN, ganttWidth - stripOffset(s)));
  const bodyHeight = (area.height - PAGE_HEADER_PX - PAGE_FOOTER_PX) / scale - HEADER_HEIGHT;
  const rowsPerPage = Math.max(1, Math.floor(bodyHeight / ROW_HEIGHT));

  const pages = useMemo<Page[]>(() => {
    const chunks: Chunk[] = [];
    for (let i = 0; i < p.rows.length; i += rowsPerPage)
      chunks.push({
        firstRow: i,
        rows: p.rows.slice(i, i + rowsPerPage),
        ganttRows: p.ganttRows.slice(i, i + rowsPerPage),
      });
    if (!chunks.length) chunks.push({ firstRow: 0, rows: [], ganttRows: [] });
    const out: Page[] = [];
    // MS Project order: down the rows first, then the next timescale strip.
    for (let strip = 0; strip < strips; strip++)
      chunks.forEach((c, chunk) => out.push({ ...c, index: out.length, chunk, strip }));
    return out;
  }, [p.rows, p.ganttRows, rowsPerPage, strips]);

  const [snapshots, setSnapshots] = useState<Record<number, SnapshotResult>>({});
  const onSnap = useCallback(
    (page: number, r: SnapshotResult) => setSnapshots((s) => ({ ...s, [page]: r })),
    [],
  );
  const ready = !needGantt || pages.every((pg) => snapshots[pg.index]);
  useEffect(() => {
    p.onProgress?.(Object.keys(snapshots).length, pages.length);
    if (ready) p.onReady();
  }, [ready, snapshots, pages.length]); // eslint-disable-line react-hooks/exhaustive-deps

  const root = document.getElementById('print-root');
  if (!root) return null;
  const localeTag = LOCALE_TAGS[p.locale];

  const formatOf = (uid: number): React.CSSProperties => {
    const f = p.taskFormats[String(uid)];
    if (!f) return {};
    return {
      background: f.background ?? undefined,
      color: f.color ?? undefined,
      fontWeight: f.bold ? 600 : undefined,
      fontStyle: f.italic ? 'italic' : undefined,
      textDecoration:
        [f.underline ? 'underline' : '', f.strike ? 'line-through' : ''].join(' ').trim() ||
        undefined,
    };
  };

  return createPortal(
    <>
      <style>{`${pageCss(settings)} #print-root .print-page { width: ${area.width}px; height: ${area.height}px; }`}</style>
      {needGantt
        ? pages
            .filter((pg) => !snapshots[pg.index])
            .slice(0, SNAPSHOTS_AT_ONCE)
            .map((pg) => (
              <GanttSnapshot
                key={`snap-${pg.index}`}
                width={stripWidth(pg.strip)}
                height={pg.ganttRows.length * ROW_HEIGHT}
                scrollLeft={stripOffset(pg.strip)}
                onReady={(r) => onSnap(pg.index, r)}
                rows={pg.ganttRows.map((r, i) => ({ ...r, index: i }))}
                links={p.links}
                zoom={zoom}
                originMs={originMs}
                endMs={endMs}
                rowHeight={ROW_HEIGHT}
                headerHeight={HEADER_HEIGHT}
                selectedUid={null}
                todayMs={p.todayMs}
                projectStartMs={p.projectStartMs}
                projectFinishMs={p.projectFinishMs}
                calendar={p.calendar}
                scrollTop={0}
                localeTag={localeTag}
                weekStartsOn={p.weekStartsOn}
                showCritical={p.showCritical}
                showBaseline={p.showBaseline}
                showSlack={p.showSlack}
                showLinks
                barStyles={p.barStyles}
              />
            ))
        : null}
      {pages.map((pg) => {
        const snap = snapshots[pg.index];
        const sw = stripWidth(pg.strip);
        const withTable = settings.content !== 'gantt' && pg.strip === 0;
        return (
          <PrintPage
            key={pg.index}
            title={settings.title}
            locale={p.locale}
            page={pg.index + 1}
            pages={pages.length}
            scale={scale}
            width={(withTable ? tableWidth + gap : 0) + sw}
          >
            {withTable ? (
              <table className="print-table" style={{ width: tableWidth }}>
                <colgroup>
                  {columns.map((c) => (
                    <col key={c.field} style={{ width: c.width }} />
                  ))}
                </colgroup>
                <thead>
                  <tr style={{ height: HEADER_HEIGHT }}>
                    {columns.map((c) => (
                      <th
                        key={c.field}
                        className={cn(
                          c.col!.align === 'right' && 'text-right',
                          c.col!.align === 'center' && 'text-center',
                        )}
                      >
                        {fieldLabel(p.doc, c.field)}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {pg.rows.map((row) =>
                    row.kind === 'group' ? (
                      <tr key={row.key} className="print-group" style={{ height: ROW_HEIGHT }}>
                        <td colSpan={columns.length} style={{ paddingLeft: 6 + row.depth * 14 }}>
                          {row.label}
                        </td>
                      </tr>
                    ) : (
                      <tr
                        key={row.key}
                        className={cn(row.task.summary && 'print-summary')}
                        style={{ height: ROW_HEIGHT, ...formatOf(row.task.uid) }}
                      >
                        {columns.map((c) => (
                          <td
                            key={c.field}
                            className={cn(
                              c.col!.align === 'right' && 'text-right',
                              c.col!.align === 'center' && 'text-center',
                            )}
                            style={
                              c.field === 'name'
                                ? {
                                    paddingLeft: 6 + (row.task.outlineLevel - 1 + row.depth) * 14,
                                  }
                                : undefined
                            }
                          >
                            {taskCellText(row.task, c.field, ctx)}
                          </td>
                        ))}
                      </tr>
                    ),
                  )}
                </tbody>
              </table>
            ) : null}
            {needGantt ? (
              <div
                className="print-gantt"
                style={{ width: sw, marginLeft: withTable ? gap : 0, overflow: 'hidden' }}
              >
                {snap ? (
                  <>
                    <img
                      src={snap.header}
                      alt=""
                      style={{
                        width: sw,
                        height: HEADER_HEIGHT,
                        display: 'block',
                      }}
                    />
                    <img
                      src={snap.body}
                      alt=""
                      style={{
                        width: sw,
                        height: pg.ganttRows.length * ROW_HEIGHT,
                        display: 'block',
                      }}
                    />
                  </>
                ) : null}
              </div>
            ) : null}
          </PrintPage>
        );
      })}
    </>,
    root,
  );
};
