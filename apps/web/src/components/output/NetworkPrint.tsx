import { msToLocal, type DisplayRow, type ProjectDocument, type Task } from '@ovoproject/core';
import { LOCALE_TAGS, fmtDuration, fmtShortDate, type Locale } from '@ovoproject/shared';
import { useEffect, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { LIGHT_PALETTE, rgba } from '../gantt/geometry';
import { COL_PITCH, GAP_X, GAP_Y, ROW_PITCH, layoutNetwork, paintNetwork, type NetworkLayout } from '../views/network';
import { PAGE_FOOTER_PX, PAGE_HEADER_PX, pageArea, pageCss, type PrintSettings } from './print';
import { PrintPage } from './PrintPage';

/** Never shrink the boxes below 60 % (text stays legible on paper); a wider diagram is tiled instead. */
const MIN_FIT = 0.6;
/** Device pixels per CSS pixel of the tiles; 2 keeps the text crisp on paper. */
const TILE_DPR = 2;

export interface NetworkPrintProps {
  settings: PrintSettings;
  doc: ProjectDocument;
  locale: Locale;
  /** Display rows of the table (filter and sort applied); group headers are skipped. */
  rows: DisplayRow[];
  showCritical: boolean;
  onReady: () => void;
  onProgress?: (done: number, total: number) => void;
}

export interface NetworkTile {
  index: number;
  /** First column / row of the layout grid on this page and how many it holds. */
  col0: number;
  cols: number;
  row0: number;
  rows: number;
  /** Region in layout pixels (zoom 1); cuts fall in the middle of the gaps. */
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * Splits the layout grid into pages of whole columns and rows at zoom `z`, ordered down the
 * rows first and then across the columns (MS Project order). An empty layout yields one page.
 */
export const networkTiles = (
  layout: Pick<NetworkLayout, 'columns'>,
  pageWidth: number,
  pageHeight: number,
  z: number,
): NetworkTile[] => {
  const nCols = layout.columns.length;
  const nRows = layout.columns.reduce((m, c) => Math.max(m, c.length), 0);
  const colsPerPage = Math.max(1, Math.floor((pageWidth / z + GAP_X) / COL_PITCH));
  const rowsPerPage = Math.max(1, Math.floor((pageHeight / z + GAP_Y) / ROW_PITCH));
  const out: NetworkTile[] = [];
  for (let c = 0; c < Math.max(1, nCols); c += colsPerPage) {
    const cols = Math.min(colsPerPage, Math.max(1, nCols) - c);
    for (let r = 0; r < Math.max(1, nRows); r += rowsPerPage) {
      const rows = Math.min(rowsPerPage, Math.max(1, nRows) - r);
      out.push({
        index: out.length,
        col0: c,
        cols,
        row0: r,
        rows,
        x: c * COL_PITCH - GAP_X / 2,
        y: r * ROW_PITCH - GAP_Y / 2,
        w: cols * COL_PITCH,
        h: rows * ROW_PITCH,
      });
    }
  }
  return out;
};

/**
 * Paged print layout of the Network Diagram: the same painter as on screen draws each page's
 * region of the layout into an off-screen canvas; "fit to page width" shrinks the boxes (down
 * to 60 %) so fewer pages are needed across. Links leaving a page are cut at its edge.
 */
export const NetworkPrint = (p: NetworkPrintProps) => {
  const { settings, doc } = p;
  const area = pageArea(settings);
  const bodyWidth = area.width;
  const bodyHeight = area.height - PAGE_HEADER_PX - PAGE_FOOTER_PX;

  const tasks = useMemo(
    () => p.rows.filter((r): r is Extract<DisplayRow, { kind: 'task' }> => r.kind === 'task').map((r) => r.task).filter((x) => !x.blank),
    [p.rows],
  );
  const layout = useMemo(() => layoutNetwork(tasks, doc.relations), [tasks, doc.relations]);
  const taskByUid = useMemo(() => new Map<number, Task>(tasks.map((x) => [x.uid, x])), [tasks]);
  const z = settings.fitWidth && layout.width > 0 ? Math.max(MIN_FIT, Math.min(1, bodyWidth / (layout.width + GAP_X))) : 1;
  const tiles = useMemo(() => networkTiles(layout, bodyWidth, bodyHeight, z), [layout, bodyWidth, bodyHeight, z]);

  const images = useMemo(() => {
    if (typeof document === 'undefined') return [];
    const percentFmt = new Intl.NumberFormat(LOCALE_TAGS[p.locale], { style: 'percent', maximumFractionDigits: 0 });
    const opts = {
      selectedUid: null,
      showCritical: p.showCritical,
      fmtDate: (ms: number) => fmtShortDate(msToLocal(ms), p.locale),
      fmtDuration: (task: Task) => fmtDuration(task.duration, p.locale, doc.project, task.estimated),
    };
    const lines = new Map<number, string[]>();
    return tiles.map((tile) => {
      const canvas = document.createElement('canvas');
      canvas.width = Math.ceil(tile.w * z * TILE_DPR);
      canvas.height = Math.ceil(tile.h * z * TILE_DPR);
      const ctx = canvas.getContext('2d');
      if (!ctx) return null;
      const k = z * TILE_DPR;
      ctx.setTransform(k, 0, 0, k, -tile.x * k, -tile.y * k);
      ctx.fillStyle = rgba(LIGHT_PALETTE.surface);
      ctx.fillRect(tile.x, tile.y, tile.w, tile.h);
      paintNetwork(ctx, layout, taskByUid, opts, LIGHT_PALETTE, { x1: tile.x, y1: tile.y, x2: tile.x + tile.w, y2: tile.y + tile.h }, lines, percentFmt);
      return canvas.toDataURL('image/png');
    });
  }, [tiles, layout, taskByUid, z, p.locale, p.showCritical, doc.project]);

  useEffect(() => {
    p.onProgress?.(tiles.length, tiles.length);
    const id = requestAnimationFrame(() => p.onReady());
    return () => cancelAnimationFrame(id);
  }, [tiles.length]); // eslint-disable-line react-hooks/exhaustive-deps

  const root = document.getElementById('print-root');
  if (!root) return null;

  return createPortal(
    <>
      <style>{`${pageCss(settings)} #print-root .print-page { width: ${area.width}px; height: ${area.height}px; }`}</style>
      {tiles.map((tile) => (
        <PrintPage key={tile.index} title={settings.title} locale={p.locale} page={tile.index + 1} pages={tiles.length} scale={1} width={Math.ceil(tile.w * z)}>
          <div className="print-tile" style={{ width: Math.ceil(tile.w * z), height: Math.ceil(tile.h * z) }}>
            {images[tile.index] ? <img src={images[tile.index]!} alt="" style={{ width: Math.ceil(tile.w * z), height: Math.ceil(tile.h * z), display: 'block' }} /> : null}
          </div>
        </PrintPage>
      ))}
    </>,
    root,
  );
};
