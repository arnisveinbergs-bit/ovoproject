/**
 * Canvas Gantt renderer (MS Project style). One canvas for the header tiers, one for the
 * body; only visible rows and the links touching them are drawn. The component knows
 * nothing about the document: it draws the rows and links it is given and reports gestures
 * through the handlers in `GanttChartProps`.
 */
import { forwardRef, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { DEFAULT_BAR_STYLES, type BarKind, type BarMarker, type BarStyle } from '@ovoproject/core';
import { cn } from '@/lib/cn';
import {
  HANDLE_R,
  LINK_GAP,
  PROGRESS_HANDLE,
  barRect,
  hitBar,
  hitLink,
  progressHandleX,
  readPalette,
  rgba,
  routeLink,
  type BarRect,
  type BarZone,
  type Palette,
  type RoutedLink,
} from './geometry';
import { DAY_MS, dayStart, formatMs, msToX, snapMs, tierCells, xToMs } from './timescale';
import type { GanttChartHandle, GanttChartProps, GanttLink, GanttRow } from './types';

const FONT = '12px Inter, ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
const DRAG_THRESHOLD = 3;

type Drag =
  | { kind: 'pending'; uid: number | null; zone: BarZone | null; link: RoutedLink | null; startX: number; startY: number; clientX: number; clientY: number }
  | { kind: 'move'; uid: number; origStart: number; origFinish: number | null; newStart: number; anchorX: number; px: number; py: number }
  | { kind: 'resize'; uid: number; origFinish: number; newFinish: number; px: number; py: number }
  | { kind: 'link'; fromUid: number; ox: number; oy: number; px: number; py: number; overUid: number | null }
  | { kind: 'progress'; uid: number; pct: number; px: number; py: number };

interface Hover {
  uid: number | null;
  zone: BarZone | null;
  link: GanttLink | null;
}

interface Tooltip {
  left: number;
  top: number;
  name: string;
  start: string;
  finish: string;
  percent: string;
  lines: string[];
}

interface Derived {
  rowAt: (GanttRow | undefined)[];
  rowByUid: Map<number, GanttRow>;
}

const linkKey = (l: GanttLink) => `${l.fromUid}>${l.toUid}:${l.type}`;

const sizeCanvas = (c: HTMLCanvasElement, w: number, h: number, dpr: number) => {
  const pw = Math.max(1, Math.round(w * dpr));
  const ph = Math.max(1, Math.round(h * dpr));
  if (c.width !== pw) c.width = pw;
  if (c.height !== ph) c.height = ph;
  c.style.width = `${w}px`;
  c.style.height = `${h}px`;
};

const roundRectPath = (ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) => {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
};

const vline = (ctx: CanvasRenderingContext2D, x: number, y1: number, y2: number) => {
  const px = Math.round(x) + 0.5;
  ctx.beginPath();
  ctx.moveTo(px, y1);
  ctx.lineTo(px, y2);
  ctx.stroke();
};

const hline = (ctx: CanvasRenderingContext2D, x1: number, x2: number, y: number) => {
  const py = Math.round(y) + 0.5;
  ctx.beginPath();
  ctx.moveTo(x1, py);
  ctx.lineTo(x2, py);
  ctx.stroke();
};

const fmtDays = (ms: number, localeTag: string): string => {
  const days = Math.round((ms / DAY_MS) * 10) / 10;
  try {
    return new Intl.NumberFormat(localeTag, { style: 'unit', unit: 'day', unitDisplay: 'short', maximumFractionDigits: 1 }).format(days);
  } catch {
    return `${days} d`;
  }
};

const fmtPct = (pct: number, localeTag: string): string => {
  try {
    return new Intl.NumberFormat(localeTag, { style: 'percent', maximumFractionDigits: 0 }).format(pct / 100);
  } catch {
    return `${Math.round(pct)}%`;
  }
};

/** Draws a small label box (canvas tooltip) with its top-left corner at (x, y). */
const drawTag = (ctx: CanvasRenderingContext2D, pal: Palette, x: number, y: number, text: string) => {
  ctx.font = FONT;
  const w = ctx.measureText(text).width + 12;
  const h = 20;
  roundRectPath(ctx, x, y, w, h, 4);
  ctx.fillStyle = rgba(pal.surface);
  ctx.fill();
  ctx.strokeStyle = rgba(pal.border);
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.fillStyle = rgba(pal.fg);
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.fillText(text, x + 6, y + h / 2);
};

const GanttChart = forwardRef<GanttChartHandle, GanttChartProps>(function GanttChart(props, ref) {
  const { t } = useTranslation();
  const rootRef = useRef<HTMLDivElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const headerRef = useRef<HTMLCanvasElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const propsRef = useRef(props);
  const derivedRef = useRef<Derived>({ rowAt: [], rowByUid: new Map() });
  const paletteRef = useRef<{ dark: boolean | null; pal: Palette }>({ dark: null, pal: readPalette() });
  const hoverRef = useRef<Hover>({ uid: null, zone: null, link: null });
  const dragRef = useRef<Drag | null>(null);
  const routedRef = useRef<RoutedLink[]>([]);
  const rafRef = useRef<number | null>(null);
  const lastReportedTopRef = useRef<number>(props.scrollTop);
  const [tooltip, setTooltip] = useState<Tooltip | null>(null);

  const derived = useMemo<Derived>(() => {
    const rowAt: (GanttRow | undefined)[] = [];
    const rowByUid = new Map<number, GanttRow>();
    for (const r of props.rows) {
      rowAt[r.index] = r;
      rowByUid.set(r.uid, r);
    }
    return { rowAt, rowByUid };
  }, [props.rows]);

  useLayoutEffect(() => {
    propsRef.current = props;
    derivedRef.current = derived;
  });

  // ---- drawing -------------------------------------------------------------------------

  const palette = (): Palette => {
    const dark = typeof document !== 'undefined' && document.documentElement.classList.contains('dark');
    if (paletteRef.current.dark !== dark) paletteRef.current = { dark, pal: readPalette() };
    return paletteRef.current.pal;
  };

  const rectOf = useCallback((row: GanttRow): BarRect | null => {
    const p = propsRef.current;
    return barRect(row, p.originMs, p.zoom.pxPerDay, p.rowHeight);
  }, []);

  const draw = useCallback(() => {
    rafRef.current = null;
    const p = propsRef.current;
    const { rowAt, rowByUid } = derivedRef.current;
    const body = bodyRef.current;
    const canvas = canvasRef.current;
    const header = headerRef.current;
    if (!body || !canvas || !header) return;
    const pal = palette();
    const w = body.clientWidth;
    const h = body.clientHeight;
    const sl = Math.round(body.scrollLeft);
    const st = Math.round(body.scrollTop);
    const dpr = (typeof window !== 'undefined' && window.devicePixelRatio) || 1;
    sizeCanvas(canvas, w, h, dpr);
    sizeCanvas(header, w, p.headerHeight, dpr);
    canvas.style.transform = `translate(${sl}px, ${st}px)`;
    const ctx = canvas.getContext('2d');
    const hctx = header.getContext('2d');
    if (!ctx || !hctx) return;

    const { pxPerDay, top, bottom } = p.zoom;
    const { originMs, rowHeight, headerHeight } = p;
    const fromMs = xToMs(sl, originMs, pxPerDay);
    const toMs = xToMs(sl + w, originMs, pxPerDay);
    const X = (ms: number) => msToX(ms, originMs, pxPerDay);
    const showLinks = p.showLinks ?? true;
    const showLabels = p.showLabels ?? true;
    const showCritical = p.showCritical ?? false;
    const showBaseline = p.showBaseline ?? false;

    // ---- header -------------------------------------------------------------------------
    hctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    hctx.clearRect(0, 0, w, headerHeight);
    hctx.fillStyle = rgba(pal.surface);
    hctx.fillRect(0, 0, w, headerHeight);
    hctx.translate(-sl, 0);
    hctx.font = FONT;
    hctx.textBaseline = 'middle';
    hctx.textAlign = 'center';
    const tierH = headerHeight / 2;
    const drawTier = (unit: typeof top, y: number, useShort: boolean) => {
      const cells = tierCells(unit, fromMs, toMs, p.weekStartsOn, p.localeTag);
      for (const c of cells) {
        const x1 = X(c.startMs);
        const x2 = X(c.endMs);
        hctx.strokeStyle = rgba(pal.border);
        hctx.lineWidth = 1;
        vline(hctx, x2, y, y + tierH);
        const vx1 = Math.max(x1, sl);
        const vx2 = Math.min(x2, sl + w);
        const avail = vx2 - vx1 - 6;
        if (avail <= 4) continue;
        let text = useShort ? c.shortLabel : c.label;
        if (hctx.measureText(text).width > avail) text = c.shortLabel;
        if (hctx.measureText(text).width > avail) continue;
        hctx.fillStyle = rgba(pal.fg);
        hctx.fillText(text, (vx1 + vx2) / 2, y + tierH / 2);
      }
    };
    drawTier(top, 0, false);
    drawTier(bottom, tierH, top === 'year' && (bottom === 'month' || bottom === 'quarter'));
    hctx.strokeStyle = rgba(pal.border);
    hline(hctx, sl, sl + w, tierH);
    hline(hctx, sl, sl + w, headerHeight - 1);

    // ---- body ---------------------------------------------------------------------------
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = rgba(pal.surface);
    ctx.fillRect(0, 0, w, h);
    ctx.translate(-sl, -st);
    ctx.font = FONT;
    ctx.lineWidth = 1;

    const rowCount = rowAt.length;
    const first = Math.max(0, Math.floor(st / rowHeight));
    const last = Math.min(rowCount - 1, Math.ceil((st + h) / rowHeight));

    // Selected row highlight.
    if (p.selectedUid != null) {
      const sel = rowByUid.get(p.selectedUid);
      if (sel && sel.index >= first && sel.index <= last) {
        ctx.fillStyle = rgba(pal.accentSoft, 0.45);
        ctx.fillRect(sl, sel.index * rowHeight, w, rowHeight);
      }
    }

    // Non-working day shading.
    if (pxPerDay >= 4) {
      ctx.fillStyle = rgba(pal.surface2, 0.85);
      for (let d = dayStart(fromMs); d < toMs; d += DAY_MS) {
        if (p.calendar.isNonWorkingDay(d)) ctx.fillRect(X(d), st, pxPerDay, h);
      }
    }

    // Row separators.
    ctx.strokeStyle = rgba(pal.border, 0.5);
    for (let i = first; i <= last + 1 && i <= rowCount; i++) hline(ctx, sl, sl + w, i * rowHeight);

    // Tier lines (bottom tier light, top tier darker).
    ctx.strokeStyle = rgba(pal.border, 0.6);
    for (const c of tierCells(bottom, fromMs, toMs, p.weekStartsOn, p.localeTag)) vline(ctx, X(c.endMs), st, st + h);
    ctx.strokeStyle = rgba(pal.border);
    for (const c of tierCells(top, fromMs, toMs, p.weekStartsOn, p.localeTag)) vline(ctx, X(c.endMs), st, st + h);

    // Project start / finish and status date.
    ctx.strokeStyle = rgba(pal.fgMuted, 0.8);
    ctx.setLineDash([2, 3]);
    for (const ms of [p.projectStartMs, p.projectFinishMs, p.statusDateMs]) {
      if (ms != null && ms >= fromMs && ms <= toMs) vline(ctx, X(ms), st, st + h);
    }
    ctx.setLineDash([]);

    // Bars.
    const drag = dragRef.current;
    const hover = hoverRef.current;
    const dragging = drag != null && drag.kind !== 'pending';
    const styleOf = (row: GanttRow): BarStyle => {
      const kind: BarKind = row.uid < 0 ? 'group' : !row.active ? 'inactive' : row.summary ? 'summary' : row.milestone || row.finishMs == null || row.finishMs <= row.startMs! ? 'milestone' : row.manual ? 'manual' : showCritical && row.critical ? 'critical' : 'task';
      const base = p.barStyles?.[kind] ?? DEFAULT_BAR_STYLES[kind];
      if (!row.style) return base;
      const o = row.style;
      return { ...base, ...Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) } as BarStyle;
    };
    const kindStyle = (kind: BarKind): BarStyle => p.barStyles?.[kind] ?? DEFAULT_BAR_STYLES[kind];
    const hatch = (x: number, y: number, w: number, h: number, color: string) => {
      ctx.save();
      ctx.beginPath();
      ctx.rect(x, y, w, h);
      ctx.clip();
      ctx.strokeStyle = color;
      ctx.lineWidth = 1;
      for (let d = -h; d < w + h; d += 5) {
        ctx.beginPath();
        ctx.moveTo(x + d, y + h);
        ctx.lineTo(x + d + h, y);
        ctx.stroke();
      }
      ctx.restore();
    };
    const drawMarker = (m: BarMarker, cx: number, cy: number, size: number) => {
      if (m.shape === 'none') return;
      const half = size / 2;
      ctx.beginPath();
      switch (m.shape) {
        case 'diamond':
          ctx.moveTo(cx, cy - half);
          ctx.lineTo(cx + half, cy);
          ctx.lineTo(cx, cy + half);
          ctx.lineTo(cx - half, cy);
          ctx.closePath();
          break;
        case 'circle':
          ctx.arc(cx, cy, half, 0, Math.PI * 2);
          break;
        case 'square':
          ctx.rect(cx - half, cy - half, size, size);
          break;
        case 'triangleUp':
        case 'arrowUp':
          ctx.moveTo(cx, cy - half);
          ctx.lineTo(cx + half, cy + half);
          ctx.lineTo(cx - half, cy + half);
          ctx.closePath();
          break;
        case 'triangleDown':
        case 'arrowDown':
          ctx.moveTo(cx - half, cy - half);
          ctx.lineTo(cx + half, cy - half);
          ctx.lineTo(cx, cy + half);
          ctx.closePath();
          break;
        case 'line':
          ctx.moveTo(cx, cy - half);
          ctx.lineTo(cx, cy + half);
          break;
      }
      if (m.framed || m.shape === 'line') {
        ctx.strokeStyle = m.color;
        ctx.lineWidth = m.shape === 'line' ? 2 : 1.5;
        ctx.stroke();
        ctx.lineWidth = 1;
      } else {
        ctx.fillStyle = m.color;
        ctx.fill();
      }
    };
    const drawText = (text: string | undefined, x: number, y: number, align: CanvasTextAlign, baseline: CanvasTextBaseline, color: string) => {
      if (!text) return;
      ctx.fillStyle = color;
      ctx.textAlign = align;
      ctx.textBaseline = baseline;
      ctx.fillText(text, x, y);
    };

    for (let i = first; i <= last; i++) {
      const row = rowAt[i];
      if (!row) continue;
      const r = rectOf(row);
      if (!r) continue;
      const st = styleOf(row);
      const isMilestone = row.milestone || row.finishMs == null || row.finishMs <= row.startMs!;
      const bh = Math.max(2, Math.round(p.rowHeight * st.height));
      const by = r.cy - bh / 2;
      const bw = r.x2 - r.x;

      if (showBaseline && row.baselineStartMs != null && row.baselineFinishMs != null) {
        const bs = kindStyle('baseline');
        const bx = X(row.baselineStartMs);
        const bwid = Math.max(2, X(row.baselineFinishMs) - bx);
        const hh = Math.max(2, Math.round(p.rowHeight * bs.height));
        ctx.fillStyle = bs.fill;
        ctx.fillRect(bx, r.y + r.h + 1, bwid, hh);
      }

      if (p.showSlack && row.slackEndMs != null && row.finishMs != null && row.slackEndMs > row.finishMs && !row.summary) {
        const ss = kindStyle('slack');
        const sx = X(row.finishMs);
        const sw = X(row.slackEndMs) - sx;
        const sh = Math.max(1, Math.round(p.rowHeight * ss.height));
        ctx.fillStyle = ss.fill;
        ctx.fillRect(sx, r.cy + bh / 2 - sh, sw, sh);
      }

      // Middle shape.
      if (!isMilestone && st.shape !== 'none') {
        if (st.shape === 'line') {
          ctx.strokeStyle = st.border;
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(r.x, r.cy);
          ctx.lineTo(r.x2, r.cy);
          ctx.stroke();
          ctx.lineWidth = 1;
        } else {
          const hh = st.shape === 'thin' ? Math.max(2, Math.round(bh * 0.45)) : bh;
          const yy = r.cy - hh / 2;
          if (row.summary || row.uid < 0) {
            ctx.fillStyle = st.pattern === 'none' ? 'transparent' : st.fill;
            if (st.pattern !== 'none') ctx.fillRect(r.x, yy, bw, hh);
            if (st.pattern === 'hatched') hatch(r.x, yy, bw, hh, st.border);
          } else {
            roundRectPath(ctx, r.x, yy, bw, hh, 3);
            if (st.pattern === 'solid') {
              ctx.fillStyle = st.fill;
              ctx.fill();
            } else if (st.pattern === 'hatched') {
              ctx.fillStyle = 'rgba(255,255,255,0.5)';
              ctx.fill();
              hatch(r.x, yy, bw, hh, st.border);
            }
            ctx.strokeStyle = st.border;
            if (!row.active) ctx.setLineDash([3, 2]);
            ctx.stroke();
            ctx.setLineDash([]);
          }
          if (!row.summary && row.uid >= 0 && row.percentComplete > 0 && st.shape === 'bar') {
            const ps = kindStyle('progress');
            const ph = Math.max(2, Math.round(p.rowHeight * ps.height));
            const pw = (bw * Math.min(100, row.percentComplete)) / 100;
            ctx.fillStyle = ps.fill;
            ctx.fillRect(r.x, r.cy - ph / 2, pw, ph);
          }
        }
      }
      // Start / end markers (milestone diamond lives in the start marker of its style).
      const msize = Math.max(6, bh);
      if (isMilestone) {
        const cx = (r.x + r.x2) / 2;
        const m = st.start.shape === 'none' ? { shape: 'diamond' as const, framed: !row.active, color: st.fill } : { ...st.start, color: row.style?.start ? st.start.color : st.fill === DEFAULT_BAR_STYLES.milestone.fill ? st.start.color : st.fill };
        drawMarker(m, cx, r.cy, r.h);
      } else {
        drawMarker(st.start, r.x, row.summary ? by : r.cy, msize);
        drawMarker(st.end, r.x2, row.summary ? by : r.cy, msize);
      }

      if (row.deadlineMs != null) {
        const ds = kindStyle('deadline');
        const dx = X(row.deadlineMs);
        ctx.fillStyle = ds.fill;
        ctx.beginPath();
        ctx.moveTo(dx - 4, r.rowTop + 2);
        ctx.lineTo(dx + 4, r.rowTop + 2);
        ctx.lineTo(dx, r.rowTop + 9);
        ctx.closePath();
        ctx.fill();
      }

      // Texts around the bar.
      const texts = row.texts ?? {};
      const rightText = texts.right ?? (showLabels && st.textRight !== 'none' ? row.label : undefined);
      const textColor = rgba(pal.fgMuted);
      const lx = r.x2 + HANDLE_R * 2 + 10;
      if (lx < sl + w) drawText(rightText, lx, r.cy, 'left', 'middle', textColor);
      drawText(texts.left, r.x - 6, r.cy, 'right', 'middle', textColor);
      drawText(texts.top, (r.x + r.x2) / 2, r.rowTop + 1, 'center', 'top', textColor);
      drawText(texts.bottom, (r.x + r.x2) / 2, r.rowTop + p.rowHeight - 1, 'center', 'bottom', textColor);
      if (texts.inside && bw > 24) {
        ctx.save();
        ctx.beginPath();
        ctx.rect(r.x + 2, by, bw - 4, bh);
        ctx.clip();
        drawText(texts.inside, r.x + 4, r.cy, 'left', 'middle', '#ffffff');
        ctx.restore();
      }

      // Hover affordances: link handle and progress handle.
      if (!dragging && hover.uid === row.uid && !row.summary) {
        const hx = r.x2 + HANDLE_R + 3;
        ctx.beginPath();
        ctx.arc(hx, r.cy, HANDLE_R, 0, Math.PI * 2);
        ctx.fillStyle = rgba(pal.surface);
        ctx.fill();
        ctx.strokeStyle = rgba(pal.accent);
        ctx.lineWidth = 1.5;
        ctx.stroke();
        ctx.lineWidth = 1;
        if (!isMilestone) {
          const gx = progressHandleX(r, row.percentComplete);
          ctx.beginPath();
          ctx.moveTo(gx, r.y + r.h);
          ctx.lineTo(gx - PROGRESS_HANDLE / 2, r.y + r.h + PROGRESS_HANDLE);
          ctx.lineTo(gx + PROGRESS_HANDLE / 2, r.y + r.h + PROGRESS_HANDLE);
          ctx.closePath();
          ctx.fillStyle = rgba(pal.fg, 0.7);
          ctx.fill();
        }
      }
    }

    // Links.
    const routed: RoutedLink[] = [];
    if (showLinks) {
      const hoveredKey = hover.link ? linkKey(hover.link) : null;
      for (const link of p.links) {
        const a = rowByUid.get(link.fromUid);
        const b = rowByUid.get(link.toUid);
        if (!a || !b) continue;
        const lo = Math.min(a.index, b.index);
        const hi = Math.max(a.index, b.index);
        if (hi < first || lo > last) continue;
        const ra = rectOf(a);
        const rb = rectOf(b);
        if (!ra || !rb) continue;
        const rl = routeLink(link, ra, rb, rowHeight);
        let minX = Infinity;
        let maxX = -Infinity;
        for (const q of rl.points) {
          if (q.x < minX) minX = q.x;
          if (q.x > maxX) maxX = q.x;
        }
        if (maxX < sl - LINK_GAP || minX > sl + w + LINK_GAP) continue;
        routed.push(rl);
        const isHover = hoveredKey != null && linkKey(link) === hoveredKey;
        const col = isHover ? pal.accent : showCritical && link.critical ? pal.danger : pal.fgMuted;
        ctx.strokeStyle = rgba(col);
        ctx.fillStyle = rgba(col);
        ctx.lineWidth = isHover ? 2 : 1;
        ctx.beginPath();
        rl.points.forEach((q, i) => {
          const qx = Math.round(q.x) + 0.5;
          const qy = Math.round(q.y) + 0.5;
          if (i === 0) ctx.moveTo(qx, qy);
          else ctx.lineTo(qx, qy);
        });
        ctx.stroke();
        const end = rl.points[rl.points.length - 1]!;
        const ex = Math.round(end.x) + 0.5;
        const ey = Math.round(end.y) + 0.5;
        const s = rl.arrow === 'right' ? -1 : 1;
        ctx.beginPath();
        ctx.moveTo(ex, ey);
        ctx.lineTo(ex + s * 6, ey - 3.5);
        ctx.lineTo(ex + s * 6, ey + 3.5);
        ctx.closePath();
        ctx.fill();
      }
      ctx.lineWidth = 1;
    }
    routedRef.current = routed;

    // Today line (over bars).
    if (p.todayMs != null && p.todayMs >= fromMs && p.todayMs <= toMs) {
      ctx.strokeStyle = rgba(pal.success);
      ctx.setLineDash([4, 3]);
      vline(ctx, X(p.todayMs), st, st + h);
      ctx.setLineDash([]);
    }

    // Drag overlays.
    if (drag && drag.kind !== 'pending') {
      const withTime = bottom === 'hour';
      if (drag.kind === 'move') {
        const row = rowByUid.get(drag.uid);
        const r = row ? rectOf(row) : null;
        if (r) {
          const bw = r.x2 - r.x;
          const gx = X(snapMs(drag.newStart, bottom));
          roundRectPath(ctx, gx, r.y, bw, r.h, 3);
          ctx.fillStyle = rgba(pal.accent, 0.35);
          ctx.fill();
          ctx.strokeStyle = rgba(pal.accent);
          ctx.setLineDash([3, 2]);
          ctx.stroke();
          ctx.setLineDash([]);
          drawTag(ctx, pal, drag.px + 12, drag.py - 28, formatMs(snapMs(drag.newStart, bottom), p.localeTag, withTime));
        }
      } else if (drag.kind === 'resize') {
        const row = rowByUid.get(drag.uid);
        const r = row ? rectOf(row) : null;
        if (r && row && row.startMs != null) {
          const nf = Math.max(row.startMs + (withTime ? 3_600_000 : DAY_MS), snapMs(drag.newFinish, bottom));
          const gw = Math.max(2, X(nf) - r.x);
          roundRectPath(ctx, r.x, r.y, gw, r.h, 3);
          ctx.fillStyle = rgba(pal.accent, 0.35);
          ctx.fill();
          ctx.strokeStyle = rgba(pal.accent);
          ctx.setLineDash([3, 2]);
          ctx.stroke();
          ctx.setLineDash([]);
          drawTag(ctx, pal, drag.px + 12, drag.py - 28, fmtDays(nf - row.startMs, p.localeTag));
        }
      } else if (drag.kind === 'link') {
        ctx.strokeStyle = rgba(pal.accent);
        ctx.setLineDash([4, 3]);
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(drag.ox, drag.oy);
        ctx.lineTo(drag.px, drag.py);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.lineWidth = 1;
        if (drag.overUid != null && drag.overUid !== drag.fromUid) {
          const row = rowByUid.get(drag.overUid);
          const r = row ? rectOf(row) : null;
          if (r) {
            ctx.strokeStyle = rgba(pal.accent);
            ctx.lineWidth = 2;
            roundRectPath(ctx, r.x - 2, r.y - 2, r.x2 - r.x + 4, r.h + 4, 4);
            ctx.stroke();
            ctx.lineWidth = 1;
          }
        }
      } else if (drag.kind === 'progress') {
        const row = rowByUid.get(drag.uid);
        const r = row ? rectOf(row) : null;
        if (r) {
          const ph = Math.max(2, Math.round(r.h * 0.3));
          ctx.fillStyle = rgba(pal.fg, 0.35);
          ctx.fillRect(r.x, r.cy - ph / 2, ((r.x2 - r.x) * drag.pct) / 100, ph);
          drawTag(ctx, pal, drag.px + 12, drag.py - 28, fmtPct(drag.pct, p.localeTag));
        }
      }
    }
  }, [rectOf]);

  const scheduleDraw = useCallback(() => {
    if (rafRef.current != null) return;
    if (typeof requestAnimationFrame === 'function') rafRef.current = requestAnimationFrame(draw);
    else rafRef.current = setTimeout(draw, 0) as unknown as number;
  }, [draw]);

  // Redraw on every props change.
  useEffect(() => {
    scheduleDraw();
  });

  // Controlled vertical scroll.
  useLayoutEffect(() => {
    const body = bodyRef.current;
    if (!body) return;
    if (Math.round(body.scrollTop) !== Math.round(props.scrollTop)) body.scrollTop = props.scrollTop;
    lastReportedTopRef.current = body.scrollTop;
    scheduleDraw();
  }, [props.scrollTop, scheduleDraw]);

  const reportScrollTop = useCallback((top: number) => {
    const body = bodyRef.current;
    if (!body) return;
    const p = propsRef.current;
    const max = Math.max(0, p.rows.length * p.rowHeight - body.clientHeight);
    const next = Math.max(0, Math.min(max, Math.round(top)));
    body.scrollTop = next;
    const actual = body.scrollTop;
    if (actual !== lastReportedTopRef.current) {
      lastReportedTopRef.current = actual;
      propsRef.current.onScrollTop(actual);
    }
    scheduleDraw();
  }, [scheduleDraw]);

  // ---- pointer handling ----------------------------------------------------------------

  const toContent = useCallback((clientX: number, clientY: number) => {
    const body = bodyRef.current!;
    const r = body.getBoundingClientRect();
    return { x: clientX - r.left + body.scrollLeft, y: clientY - r.top + body.scrollTop };
  }, []);

  const rowAtY = useCallback((y: number): GanttRow | undefined => {
    const idx = Math.floor(y / propsRef.current.rowHeight);
    return idx >= 0 ? derivedRef.current.rowAt[idx] : undefined;
  }, []);

  const hitAt = useCallback(
    (x: number, y: number): { row: GanttRow; rect: BarRect; zone: BarZone } | null => {
      const row = rowAtY(y);
      if (!row) return null;
      const rect = rectOf(row);
      if (!rect) return null;
      const zone = hitBar(row, rect, x, y, true);
      return zone ? { row, rect, zone } : null;
    },
    [rectOf, rowAtY],
  );

  const setCursor = (cursor: string) => {
    const body = bodyRef.current;
    if (body && body.style.cursor !== cursor) body.style.cursor = cursor;
  };

  const cursorFor = (hit: { row: GanttRow; zone: BarZone } | null, link: RoutedLink | null): string => {
    if (link) return 'pointer';
    if (!hit) return 'default';
    if (hit.row.summary) return 'default';
    switch (hit.zone) {
      case 'resize':
        return 'ew-resize';
      case 'handle':
        return 'crosshair';
      case 'progress':
        return 'ew-resize';
      default:
        return 'move';
    }
  };

  const updateHover = useCallback(
    (clientX: number, clientY: number) => {
      const { x, y } = toContent(clientX, clientY);
      const hit = hitAt(x, y);
      const link = hit ? null : hitLink(routedRef.current, x, y);
      const prev = hoverRef.current;
      const nextUid = hit?.row.uid ?? null;
      const nextZone = hit?.zone ?? null;
      const nextLink = link?.link ?? null;
      const changed = prev.uid !== nextUid || prev.zone !== nextZone || (prev.link ? linkKey(prev.link) : null) !== (nextLink ? linkKey(nextLink) : null);
      setCursor(cursorFor(hit, link));
      if (!changed) return;
      hoverRef.current = { uid: nextUid, zone: nextZone, link: nextLink };
      if (hit && prev.uid !== nextUid) {
        const p = propsRef.current;
        const root = rootRef.current!.getBoundingClientRect();
        const withTime = p.zoom.bottom === 'hour';
        setTooltip({
          left: clientX - root.left + 14,
          top: clientY - root.top + 18,
          name: hit.row.name,
          start: hit.row.startMs != null ? formatMs(hit.row.startMs, p.localeTag, withTime) : '',
          finish: hit.row.finishMs != null ? formatMs(hit.row.finishMs, p.localeTag, withTime) : '',
          percent: fmtPct(hit.row.percentComplete, p.localeTag),
          lines: hit.row.tooltip ?? [],
        });
      } else if (!hit) {
        setTooltip(null);
      }
      scheduleDraw();
    },
    [hitAt, scheduleDraw, toContent],
  );

  const clearHover = useCallback(() => {
    if (hoverRef.current.uid == null && hoverRef.current.link == null) return;
    hoverRef.current = { uid: null, zone: null, link: null };
    setTooltip(null);
    setCursor('default');
    scheduleDraw();
  }, [scheduleDraw]);

  useEffect(() => {
    const body = bodyRef.current;
    if (!body) return;

    const onScroll = () => {
      const top = body.scrollTop;
      if (top !== lastReportedTopRef.current) {
        lastReportedTopRef.current = top;
        propsRef.current.onScrollTop(top);
      }
      scheduleDraw();
    };

    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey || e.metaKey) return; // zoom is the parent's business
      e.preventDefault();
      const p = propsRef.current;
      const unit = e.deltaMode === 1 ? p.rowHeight : e.deltaMode === 2 ? body.clientHeight : 1;
      const dx = e.deltaX * unit;
      const dy = e.deltaY * unit;
      if (e.shiftKey) {
        body.scrollLeft += dx || dy;
        scheduleDraw();
        return;
      }
      if (dx) body.scrollLeft += dx;
      if (dy) reportScrollTop(lastReportedTopRef.current + dy);
      else scheduleDraw();
    };

    const onPointerDown = (e: PointerEvent) => {
      if (e.button !== 0) return;
      const { x, y } = toContent(e.clientX, e.clientY);
      const hit = hitAt(x, y);
      const link = hit ? null : hitLink(routedRef.current, x, y);
      const row = hit?.row ?? rowAtY(y);
      let zone = hit?.zone ?? null;
      if (hit && e.altKey && zone === 'body') zone = 'handle';
      dragRef.current = { kind: 'pending', uid: row?.uid ?? null, zone: hit ? zone : null, link, startX: x, startY: y, clientX: e.clientX, clientY: e.clientY };
      try {
        body.setPointerCapture?.(e.pointerId);
      } catch {
        /* jsdom or unsupported */
      }
    };

    const onPointerMove = (e: PointerEvent) => {
      const drag = dragRef.current;
      if (!drag) {
        updateHover(e.clientX, e.clientY);
        return;
      }
      const { x, y } = toContent(e.clientX, e.clientY);
      const p = propsRef.current;
      if (drag.kind === 'pending') {
        if (Math.abs(x - drag.startX) < DRAG_THRESHOLD && Math.abs(y - drag.startY) < DRAG_THRESHOLD) return;
        const row = drag.uid != null ? derivedRef.current.rowByUid.get(drag.uid) : undefined;
        if (!row || !drag.zone || row.summary || row.startMs == null) return;
        const rect = rectOf(row)!;
        setTooltip(null);
        switch (drag.zone) {
          case 'body':
            dragRef.current = { kind: 'move', uid: row.uid, origStart: row.startMs, origFinish: row.finishMs, newStart: row.startMs, anchorX: drag.startX, px: x, py: y };
            setCursor('move');
            break;
          case 'resize':
            if (row.milestone || row.finishMs == null) return;
            dragRef.current = { kind: 'resize', uid: row.uid, origFinish: row.finishMs, newFinish: row.finishMs, px: x, py: y };
            setCursor('ew-resize');
            break;
          case 'handle':
            dragRef.current = { kind: 'link', fromUid: row.uid, ox: rect.x2 + HANDLE_R + 3, oy: rect.cy, px: x, py: y, overUid: null };
            setCursor('alias');
            break;
          case 'progress':
            dragRef.current = { kind: 'progress', uid: row.uid, pct: row.percentComplete, px: x, py: y };
            setCursor('ew-resize');
            break;
        }
        return;
      }
      const d = dragRef.current!;
      const pxPerDay = p.zoom.pxPerDay;
      if (d.kind === 'move') {
        const deltaMs = ((x - d.anchorX) / pxPerDay) * DAY_MS;
        dragRef.current = { ...d, newStart: d.origStart + deltaMs, px: x, py: y };
      } else if (d.kind === 'resize') {
        dragRef.current = { ...d, newFinish: xToMs(x, p.originMs, pxPerDay), px: x, py: y };
      } else if (d.kind === 'link') {
        // A generous target: anywhere on the row within a few px of its bar.
        const row = rowAtY(y);
        const r = row ? rectOf(row) : null;
        const over = row && r && !row.summary && row.uid !== d.fromUid && x >= r.x - 12 && x <= r.x2 + 12 ? row.uid : null;
        dragRef.current = { ...d, px: x, py: y, overUid: over };
      } else if (d.kind === 'progress') {
        const row = derivedRef.current.rowByUid.get(d.uid);
        const r = row ? rectOf(row) : null;
        if (r) {
          const pct = Math.round(Math.max(0, Math.min(100, ((x - r.x) / Math.max(1, r.x2 - r.x)) * 100)));
          dragRef.current = { ...d, pct, px: x, py: y };
        }
      }
      scheduleDraw();
    };

    const finishDrag = (e: PointerEvent, cancelled: boolean) => {
      const drag = dragRef.current;
      dragRef.current = null;
      try {
        body.releasePointerCapture?.(e.pointerId);
      } catch {
        /* ignore */
      }
      if (!drag) return;
      const p = propsRef.current;
      if (!cancelled) {
        if (drag.kind === 'pending') {
          if (drag.link) p.onLinkClick?.(drag.link.link, drag.clientX, drag.clientY);
          else if (drag.uid != null) p.onSelect?.(drag.uid);
        } else if (drag.kind === 'move') {
          const ns = snapMs(drag.newStart, p.zoom.bottom);
          if (ns !== drag.origStart) p.onMoveTask?.(drag.uid, ns);
        } else if (drag.kind === 'resize') {
          const row = derivedRef.current.rowByUid.get(drag.uid);
          const minStep = p.zoom.bottom === 'hour' ? 3_600_000 : DAY_MS;
          const nf = Math.max((row?.startMs ?? 0) + minStep, snapMs(drag.newFinish, p.zoom.bottom));
          if (nf !== drag.origFinish) p.onResizeTask?.(drag.uid, nf);
        } else if (drag.kind === 'link') {
          if (drag.overUid != null && drag.overUid !== drag.fromUid) p.onLink?.(drag.fromUid, drag.overUid);
        } else if (drag.kind === 'progress') {
          p.onSetProgress?.(drag.uid, drag.pct);
        }
      }
      updateHover(e.clientX, e.clientY);
      scheduleDraw();
    };

    const onPointerUp = (e: PointerEvent) => finishDrag(e, false);
    const onPointerCancel = (e: PointerEvent) => finishDrag(e, true);
    const onPointerLeave = () => {
      if (!dragRef.current) clearHover();
    };
    const onDblClick = (e: MouseEvent) => {
      const { x, y } = toContent(e.clientX, e.clientY);
      const hit = hitAt(x, y);
      if (hit) propsRef.current.onOpenTask?.(hit.row.uid);
    };

    body.addEventListener('scroll', onScroll, { passive: true });
    body.addEventListener('wheel', onWheel, { passive: false });
    body.addEventListener('pointerdown', onPointerDown);
    body.addEventListener('pointermove', onPointerMove);
    body.addEventListener('pointerup', onPointerUp);
    body.addEventListener('pointercancel', onPointerCancel);
    body.addEventListener('pointerleave', onPointerLeave);
    body.addEventListener('dblclick', onDblClick);

    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(() => scheduleDraw());
      ro.observe(body);
    }
    window.addEventListener('resize', scheduleDraw);
    // Theme switches toggle the `dark` class on <html>; the palette is re-read on the next draw.
    let mo: MutationObserver | null = null;
    if (typeof MutationObserver !== 'undefined') {
      mo = new MutationObserver(() => scheduleDraw());
      mo.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
    }

    return () => {
      mo?.disconnect();
      body.removeEventListener('scroll', onScroll);
      body.removeEventListener('wheel', onWheel);
      body.removeEventListener('pointerdown', onPointerDown);
      body.removeEventListener('pointermove', onPointerMove);
      body.removeEventListener('pointerup', onPointerUp);
      body.removeEventListener('pointercancel', onPointerCancel);
      body.removeEventListener('pointerleave', onPointerLeave);
      body.removeEventListener('dblclick', onDblClick);
      ro?.disconnect();
      window.removeEventListener('resize', scheduleDraw);
      if (rafRef.current != null) {
        if (typeof cancelAnimationFrame === 'function') cancelAnimationFrame(rafRef.current);
        clearTimeout(rafRef.current);
        rafRef.current = null;
      }
    };
  }, [clearHover, hitAt, rectOf, reportScrollTop, rowAtY, scheduleDraw, toContent, updateHover]);

  // ---- imperative handle ---------------------------------------------------------------

  useImperativeHandle(
    ref,
    (): GanttChartHandle => ({
      scrollToMs: (ms, align) => {
        const body = bodyRef.current;
        if (!body) return;
        const p = propsRef.current;
        const x = msToX(ms, p.originMs, p.zoom.pxPerDay);
        body.scrollLeft = Math.max(0, align === 'center' ? x - body.clientWidth / 2 : x);
        scheduleDraw();
      },
      scrollToRow: (index) => reportScrollTop(index * propsRef.current.rowHeight),
      getScrollLeft: () => bodyRef.current?.scrollLeft ?? 0,
      setScrollLeft: (x) => {
        const body = bodyRef.current;
        if (!body) return;
        body.scrollLeft = Math.max(0, x);
        scheduleDraw();
      },
    }),
    [reportScrollTop, scheduleDraw],
  );

  // ---- render --------------------------------------------------------------------------

  const totalWidth = Math.max(1, Math.ceil(msToX(props.endMs, props.originMs, props.zoom.pxPerDay)));
  const totalHeight = Math.max(1, props.rows.length * props.rowHeight);
  const ariaLabel = t('tasks:column.name');

  return (
    <div ref={rootRef} className={cn('relative flex h-full w-full flex-col overflow-hidden bg-surface select-none')}>
      <canvas ref={headerRef} role="img" aria-label={ariaLabel} className="block shrink-0 border-b border-border" style={{ height: props.headerHeight }} />
      <div ref={bodyRef} className="relative min-h-0 flex-1 overflow-auto" style={{ overscrollBehavior: 'contain' }}>
        <div className="relative" style={{ width: totalWidth, height: totalHeight }}>
          <canvas ref={canvasRef} role="img" aria-label={ariaLabel} className="absolute top-0 left-0 block" style={{ willChange: 'transform' }} />
        </div>
      </div>
      {tooltip ? (
        <div
          className="pointer-events-none absolute z-10 max-w-xs rounded-md border border-border bg-surface px-2 py-1 text-xs text-fg shadow-panel"
          style={{ left: tooltip.left, top: tooltip.top }}
        >
          <div className="truncate font-medium">{tooltip.name}</div>
          {tooltip.start ? (
            <div className="text-fg-muted">
              {t('tasks:column.start')}: {tooltip.start}
            </div>
          ) : null}
          {tooltip.finish ? (
            <div className="text-fg-muted">
              {t('tasks:column.finish')}: {tooltip.finish}
            </div>
          ) : null}
          <div className="text-fg-muted">
            {t('tasks:column.percentComplete')}: {tooltip.percent}
          </div>
          {tooltip.lines.map((line, i) => (
            <div key={i} className={i === 0 ? 'mt-1 border-t border-border pt-1 text-fg' : 'text-fg-muted'}>
              {line}
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
});

export default GanttChart;
