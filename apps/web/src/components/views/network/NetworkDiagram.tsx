/**
 * Network Diagram (PERT chart), MS Project style. One canvas covers the visible part of a
 * scrollable, pannable container; only the nodes and links intersecting the viewport are
 * drawn, so thousands of tasks stay responsive. The layout itself is pure (`layout.ts`).
 *
 * Gestures: click a node selects it, double-click opens it, dragging empty space pans,
 * the wheel scrolls and Ctrl/Cmd + wheel zooms around the pointer (0.25–2). A small overlay
 * toolbar offers zoom in / out / 100 % / fit.
 */
import { localToMs, type Relation, type Task } from '@ovoproject/core';
import { Maximize2, ZoomIn, ZoomOut } from 'lucide-react';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/cn';
import { Button } from '@/ui/button';
import { readPalette, rgba, type Palette } from '../../gantt/geometry';
import { COL_PITCH, NODE_H, NODE_W, ROW_PITCH, layoutNetwork, nodeAt, type NetworkLayout, type NetworkNode } from './layout';

export interface NetworkDiagramProps {
  /** Every non-blank task in outline order (summaries included). */
  tasks: Task[];
  relations: Relation[];
  selectedUid: number | null;
  onSelect: (uid: number) => void;
  onOpenTask: (uid: number) => void;
  /** Locale tag for number formatting, e.g. "lv-LV". */
  localeTag: string;
  showCritical: boolean;
  /** Formats a local-as-UTC instant as a short date. */
  fmtDate: (ms: number) => string;
  /** Formats the task's duration, e.g. "5 d". */
  fmtDuration: (task: Task) => string;
  className?: string;
}

export const MIN_ZOOM = 0.25;
export const MAX_ZOOM = 2;
const ZOOM_STEP = 1.25;
const DRAG_THRESHOLD = 3;
const FONT_FAMILY = 'Inter, ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
const FONT = `11px ${FONT_FAMILY}`;
const FONT_BOLD = `600 11px ${FONT_FAMILY}`;
const PAD = 8;
const LINE_H = 14;
const ARROW = 6;

const clampZoom = (z: number) => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, z));

interface Drag {
  pointerId: number;
  startX: number;
  startY: number;
  scrollLeft: number;
  scrollTop: number;
  hitUid: number | null;
  moved: boolean;
}

const roundRect = (ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) => {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
};

/** Truncates `text` with an ellipsis so it fits `maxW` at the current font. */
const ellipsize = (ctx: CanvasRenderingContext2D, text: string, maxW: number): string => {
  if (ctx.measureText(text).width <= maxW) return text;
  let lo = 0;
  let hi = text.length;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (ctx.measureText(text.slice(0, mid) + '…').width <= maxW) lo = mid;
    else hi = mid - 1;
  }
  return text.slice(0, lo).trimEnd() + '…';
};

/** Splits `text` into at most two lines that fit `maxW`; the second is ellipsised. */
const wrapTwoLines = (ctx: CanvasRenderingContext2D, text: string, maxW: number): string[] => {
  if (ctx.measureText(text).width <= maxW) return [text];
  const words = text.split(/\s+/);
  let first = '';
  let i = 0;
  for (; i < words.length; i++) {
    const next = first ? `${first} ${words[i]}` : words[i]!;
    if (ctx.measureText(next).width > maxW) break;
    first = next;
  }
  if (!first) {
    // A single word longer than the line: hard-break it.
    first = ellipsize(ctx, words[0]!, maxW).replace(/…$/, '');
    i = 1;
    const rest = words[0]!.slice(first.length) + (words.length > 1 ? ' ' + words.slice(1).join(' ') : '');
    return [first, ellipsize(ctx, rest, maxW)];
  }
  return [first, ellipsize(ctx, words.slice(i).join(' '), maxW)];
};

/** Draws one node box with its text. `lines` caches the wrapped name per uid. */
/** What the painter needs to know besides the layout: the same options the view receives. */
export type NetworkPaintOptions = Pick<NetworkDiagramProps, 'selectedUid' | 'showCritical' | 'fmtDate' | 'fmtDuration'>;

const drawNode = (
  ctx: CanvasRenderingContext2D,
  node: NetworkNode,
  task: Task,
  p: NetworkPaintOptions,
  pal: Palette,
  lines: Map<number, string[]>,
  percentFmt: Intl.NumberFormat,
) => {
  const textW = NODE_W - PAD * 2;
  const { x, y } = node;
  const critical = p.showCritical && task.critical;
  const selected = p.selectedUid === task.uid;
  const done = task.percentComplete >= 100;

  roundRect(ctx, x + 0.5, y + 0.5, NODE_W - 1, NODE_H - 1, 4);
  ctx.fillStyle = critical ? rgba(pal.danger, 0.1) : rgba(pal.surface);
  ctx.fill();
  ctx.lineWidth = selected ? 2.5 : task.summary ? 1.5 : 1;
  ctx.strokeStyle = selected ? rgba(pal.accent) : critical ? rgba(pal.danger) : rgba(pal.fgMuted, task.summary ? 0.9 : 0.6);
  ctx.stroke();

  if (task.summary) {
    // Thick bar across the top, like a summary bar.
    ctx.fillStyle = critical ? rgba(pal.danger) : rgba(pal.fg);
    ctx.fillRect(x + 1, y + 1, NODE_W - 2, 5);
  }
  if (task.milestone) {
    // Rotated square in the top-right corner marks a milestone.
    const cx = x + NODE_W - 11;
    const cy = y + 11;
    ctx.beginPath();
    ctx.moveTo(cx, cy - 6);
    ctx.lineTo(cx + 6, cy);
    ctx.lineTo(cx, cy + 6);
    ctx.lineTo(cx - 6, cy);
    ctx.closePath();
    ctx.fillStyle = critical ? rgba(pal.danger) : rgba(pal.accent);
    ctx.fill();
  }

  // Text: ID + name on up to two lines, then dates, then duration and percent.
  const nameW = task.milestone ? textW - 16 : textW;
  let nameLines = lines.get(task.uid);
  if (!nameLines) {
    ctx.font = FONT_BOLD;
    nameLines = wrapTwoLines(ctx, `${task.id}  ${task.name}`, nameW);
    lines.set(task.uid, nameLines);
  }
  const top = y + (task.summary ? 8 : 6);
  ctx.fillStyle = rgba(pal.fg);
  ctx.font = FONT_BOLD;
  ctx.fillText(nameLines[0]!, x + PAD, top + LINE_H / 2);
  if (nameLines[1]) ctx.fillText(nameLines[1], x + PAD, top + LINE_H + LINE_H / 2);

  ctx.font = FONT;
  ctx.fillStyle = rgba(pal.fgMuted);
  const startMs = task.start ? localToMs(task.start) : null;
  const finishMs = task.finish ? localToMs(task.finish) : null;
  const dates = startMs != null && finishMs != null ? `${p.fmtDate(startMs)} – ${p.fmtDate(finishMs)}` : startMs != null ? p.fmtDate(startMs) : '';
  const y3 = y + NODE_H - PAD - LINE_H - LINE_H / 2;
  const y4 = y + NODE_H - PAD - LINE_H / 2;
  if (dates) ctx.fillText(ellipsize(ctx, dates, textW), x + PAD, y3);
  const info = `${p.fmtDuration(task)}  ·  ${percentFmt.format(task.percentComplete / 100)}`;
  ctx.fillText(ellipsize(ctx, info, textW), x + PAD, y4);

  if (done) {
    // Completed tasks are crossed out, as in MS Project.
    ctx.strokeStyle = rgba(pal.fgMuted, 0.8);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x + 2, y + 2);
    ctx.lineTo(x + NODE_W - 2, y + NODE_H - 2);
    ctx.moveTo(x + NODE_W - 2, y + 2);
    ctx.lineTo(x + 2, y + NODE_H - 2);
    ctx.stroke();
  }
};

/** Culling rectangle in layout pixels (zoom 1). */
export interface NetworkViewRect {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

/**
 * Paints the links and nodes intersecting `view` in layout coordinates. The caller has set the
 * transform (device pixels, scroll offset, zoom); the same painter serves the interactive
 * view and the print tiles, so both look identical.
 */
export const paintNetwork = (
  ctx: CanvasRenderingContext2D,
  lay: NetworkLayout,
  taskByUid: Map<number, Task>,
  p: NetworkPaintOptions,
  pal: Palette,
  view: NetworkViewRect,
  lines: Map<number, string[]>,
  percentFmt: Intl.NumberFormat,
) => {
  const { x1: vx1, y1: vy1, x2: vx2, y2: vy2 } = view;

  // Links first, so the boxes cover their ends.
  ctx.lineWidth = 1.25;
  ctx.lineJoin = 'round';
  for (const e of lay.edges) {
    if (e.maxX < vx1 || e.minX > vx2 || e.maxY < vy1 || e.minY > vy2) continue;
    const from = taskByUid.get(e.fromUid);
    const to = taskByUid.get(e.toUid);
    const critical = p.showCritical && !!from?.critical && !!to?.critical;
    const color = critical ? rgba(pal.danger) : rgba(pal.fgMuted);
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.beginPath();
    e.points.forEach((pt, i) => (i === 0 ? ctx.moveTo(pt.x, pt.y) : ctx.lineTo(pt.x, pt.y)));
    ctx.stroke();
    const end = e.points[e.points.length - 1]!;
    ctx.beginPath();
    ctx.moveTo(end.x, end.y);
    ctx.lineTo(end.x - ARROW, end.y - ARROW / 2);
    ctx.lineTo(end.x - ARROW, end.y + ARROW / 2);
    ctx.closePath();
    ctx.fill();
  }

  // Nodes in the visible columns / rows only.
  const c0 = Math.max(0, Math.floor(vx1 / COL_PITCH));
  const c1 = Math.min(lay.columns.length - 1, Math.floor(vx2 / COL_PITCH));
  const r0 = Math.max(0, Math.floor(vy1 / ROW_PITCH));
  const r1 = Math.floor(vy2 / ROW_PITCH);
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  for (let c = c0; c <= c1; c++) {
    const column = lay.columns[c];
    if (!column) continue;
    const last = Math.min(column.length - 1, r1);
    for (let r = r0; r <= last; r++) {
      const node = column[r]!;
      const task = taskByUid.get(node.uid);
      if (!task) continue;
      drawNode(ctx, node, task, p, pal, lines, percentFmt);
    }
  }
};

const NetworkDiagram = (props: NetworkDiagramProps) => {
  const { t } = useTranslation('views');
  const bodyRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [zoom, setZoom] = useState(1);
  const zoomRef = useRef(1);
  const propsRef = useRef(props);
  const rafRef = useRef(0);
  const dragRef = useRef<Drag | null>(null);
  const paletteRef = useRef<{ dark: boolean | null; pal: Palette }>({ dark: null, pal: readPalette() });
  const pendingScrollRef = useRef<{ left: number; top: number } | null>(null);

  const layout: NetworkLayout = useMemo(() => layoutNetwork(props.tasks, props.relations), [props.tasks, props.relations]);
  const taskByUid = useMemo(() => {
    const m = new Map<number, Task>();
    for (const task of props.tasks) m.set(task.uid, task);
    return m;
  }, [props.tasks]);
  const layoutRef = useRef(layout);
  const taskByUidRef = useRef(taskByUid);
  // Wrapped name lines per uid; filled lazily while drawing, dropped whenever the tasks change.
  const linesRef = useRef(new Map<number, string[]>());
  const linesForRef = useRef(props.tasks);

  const percentFmt = useMemo(() => {
    try {
      return new Intl.NumberFormat(props.localeTag, { style: 'percent', maximumFractionDigits: 0 });
    } catch {
      return new Intl.NumberFormat('en', { style: 'percent', maximumFractionDigits: 0 });
    }
  }, [props.localeTag]);
  const percentFmtRef = useRef(percentFmt);

  useLayoutEffect(() => {
    propsRef.current = props;
    layoutRef.current = layout;
    taskByUidRef.current = taskByUid;
    if (linesForRef.current !== props.tasks) {
      linesForRef.current = props.tasks;
      linesRef.current = new Map();
    }
    percentFmtRef.current = percentFmt;
    zoomRef.current = zoom;
  });

  // ---- drawing -------------------------------------------------------------------------

  const draw = useCallback(() => {
    const body = bodyRef.current;
    const canvas = canvasRef.current;
    if (!body || !canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const p = propsRef.current;
    const lay = layoutRef.current;
    const z = zoomRef.current;
    const dark = typeof document !== 'undefined' && document.documentElement.classList.contains('dark');
    if (paletteRef.current.dark !== dark) paletteRef.current = { dark, pal: readPalette() };
    const pal = paletteRef.current.pal;
    const w = body.clientWidth;
    const h = body.clientHeight;
    const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;
    }
    const sl = body.scrollLeft;
    const st = body.scrollTop;
    canvas.style.transform = `translate(${sl}px, ${st}px)`;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = rgba(pal.surface);
    ctx.fillRect(0, 0, w, h);
    ctx.translate(-sl, -st);
    ctx.scale(z, z);

    // Visible rectangle in layout pixels.
    const view = { x1: sl / z, y1: st / z, x2: (sl + w) / z, y2: (st + h) / z };
    paintNetwork(ctx, lay, taskByUidRef.current, p, pal, view, linesRef.current, percentFmtRef.current);
  }, []);

  const scheduleDraw = useCallback(() => {
    if (rafRef.current) return;
    rafRef.current = requestAnimationFrame(() => {
      rafRef.current = 0;
      draw();
    });
  }, [draw]);

  useEffect(() => {
    scheduleDraw();
  }, [props, layout, zoom, scheduleDraw]);

  useEffect(() => () => cancelAnimationFrame(rafRef.current), []);

  // Apply the scroll position computed for a zoom change once the spacer has the new size.
  useLayoutEffect(() => {
    const body = bodyRef.current;
    const pending = pendingScrollRef.current;
    if (body && pending) {
      body.scrollLeft = Math.max(0, pending.left);
      body.scrollTop = Math.max(0, pending.top);
      pendingScrollRef.current = null;
    }
    draw();
  }, [zoom, draw]);

  // ---- zoom ----------------------------------------------------------------------------

  /** Zooms so the layout point under the body-relative point (px, py) stays put. */
  const zoomAt = useCallback((next: number, px: number, py: number) => {
    const body = bodyRef.current;
    const z = clampZoom(next);
    const cur = zoomRef.current;
    if (!body || z === cur) return;
    const lx = (body.scrollLeft + px) / cur;
    const ly = (body.scrollTop + py) / cur;
    pendingScrollRef.current = { left: lx * z - px, top: ly * z - py };
    zoomRef.current = z;
    setZoom(z);
  }, []);

  const zoomCentered = useCallback(
    (factor: number) => {
      const body = bodyRef.current;
      if (!body) return;
      zoomAt(zoomRef.current * factor, body.clientWidth / 2, body.clientHeight / 2);
    },
    [zoomAt],
  );

  const zoomReset = useCallback(() => {
    const body = bodyRef.current;
    if (!body) return;
    zoomAt(1, body.clientWidth / 2, body.clientHeight / 2);
  }, [zoomAt]);

  const zoomFit = useCallback(() => {
    const body = bodyRef.current;
    const lay = layoutRef.current;
    if (!body || lay.width <= 0 || lay.height <= 0) return;
    const z = clampZoom(Math.min((body.clientWidth - 16) / lay.width, (body.clientHeight - 16) / lay.height));
    pendingScrollRef.current = { left: 0, top: 0 };
    zoomRef.current = z;
    setZoom(z);
  }, []);

  // ---- gestures ------------------------------------------------------------------------

  const hitAt = useCallback((clientX: number, clientY: number): NetworkNode | null => {
    const body = bodyRef.current;
    if (!body) return null;
    const rect = body.getBoundingClientRect();
    const z = zoomRef.current;
    const lx = (clientX - rect.left + body.scrollLeft) / z;
    const ly = (clientY - rect.top + body.scrollTop) / z;
    return nodeAt(layoutRef.current, lx, ly);
  }, []);

  useEffect(() => {
    const body = bodyRef.current;
    if (!body) return;

    const onScroll = () => scheduleDraw();
    const onWheel = (e: WheelEvent) => {
      if (!(e.ctrlKey || e.metaKey)) return;
      e.preventDefault();
      const rect = body.getBoundingClientRect();
      const factor = Math.exp(-e.deltaY * 0.0015);
      zoomAt(zoomRef.current * factor, e.clientX - rect.left, e.clientY - rect.top);
    };
    const onPointerDown = (e: PointerEvent) => {
      if (e.button !== 0) return;
      const hit = hitAt(e.clientX, e.clientY);
      dragRef.current = {
        pointerId: e.pointerId,
        startX: e.clientX,
        startY: e.clientY,
        scrollLeft: body.scrollLeft,
        scrollTop: body.scrollTop,
        hitUid: hit?.uid ?? null,
        moved: false,
      };
      try {
        body.setPointerCapture(e.pointerId);
      } catch {
        /* jsdom */
      }
    };
    const onPointerMove = (e: PointerEvent) => {
      const d = dragRef.current;
      if (!d || d.pointerId !== e.pointerId) {
        const hit = hitAt(e.clientX, e.clientY);
        body.style.cursor = hit ? 'pointer' : 'grab';
        return;
      }
      const dx = e.clientX - d.startX;
      const dy = e.clientY - d.startY;
      if (!d.moved && Math.abs(dx) < DRAG_THRESHOLD && Math.abs(dy) < DRAG_THRESHOLD) return;
      d.moved = true;
      if (d.hitUid == null) {
        body.style.cursor = 'grabbing';
        body.scrollLeft = d.scrollLeft - dx;
        body.scrollTop = d.scrollTop - dy;
      }
    };
    const endDrag = (e: PointerEvent, click: boolean) => {
      const d = dragRef.current;
      if (!d || d.pointerId !== e.pointerId) return;
      dragRef.current = null;
      body.style.cursor = '';
      try {
        body.releasePointerCapture(e.pointerId);
      } catch {
        /* jsdom */
      }
      if (click && !d.moved && d.hitUid != null) propsRef.current.onSelect(d.hitUid);
    };
    const onPointerUp = (e: PointerEvent) => endDrag(e, true);
    const onPointerCancel = (e: PointerEvent) => endDrag(e, false);
    const onDblClick = (e: MouseEvent) => {
      const hit = hitAt(e.clientX, e.clientY);
      if (hit) propsRef.current.onOpenTask(hit.uid);
    };

    body.addEventListener('scroll', onScroll, { passive: true });
    body.addEventListener('wheel', onWheel, { passive: false });
    body.addEventListener('pointerdown', onPointerDown);
    body.addEventListener('pointermove', onPointerMove);
    body.addEventListener('pointerup', onPointerUp);
    body.addEventListener('pointercancel', onPointerCancel);
    body.addEventListener('dblclick', onDblClick);
    window.addEventListener('resize', scheduleDraw);
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => scheduleDraw()) : null;
    ro?.observe(body);
    const mo =
      typeof MutationObserver !== 'undefined' && typeof document !== 'undefined'
        ? new MutationObserver(() => scheduleDraw())
        : null;
    mo?.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
    return () => {
      body.removeEventListener('scroll', onScroll);
      body.removeEventListener('wheel', onWheel);
      body.removeEventListener('pointerdown', onPointerDown);
      body.removeEventListener('pointermove', onPointerMove);
      body.removeEventListener('pointerup', onPointerUp);
      body.removeEventListener('pointercancel', onPointerCancel);
      body.removeEventListener('dblclick', onDblClick);
      window.removeEventListener('resize', scheduleDraw);
      ro?.disconnect();
      mo?.disconnect();
    };
  }, [hitAt, scheduleDraw, zoomAt]);

  // ---- render --------------------------------------------------------------------------

  const spacerW = Math.max(1, Math.ceil(layout.width * zoom) + PAD * 2);
  const spacerH = Math.max(1, Math.ceil(layout.height * zoom) + PAD * 2);
  const ariaLabel = t('network.diagram', { count: layout.nodes.length });

  return (
    <div className={cn('relative h-full w-full overflow-hidden bg-surface select-none', props.className)}>
      <div ref={bodyRef} className="relative h-full w-full overflow-auto" style={{ overscrollBehavior: 'contain', touchAction: 'none' }}>
        <div className="relative" style={{ width: spacerW, height: spacerH }}>
          <canvas ref={canvasRef} role="img" aria-label={ariaLabel} className="absolute top-0 left-0 block" style={{ willChange: 'transform' }} />
        </div>
      </div>
      {layout.nodes.length === 0 ? (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center text-sm text-fg-muted">{t('network.empty')}</div>
      ) : null}
      <div className="absolute top-2 right-2 flex items-center gap-1 rounded-md border border-border bg-surface/90 p-1 shadow-panel backdrop-blur">
        <Button size="icon" variant="ghost" aria-label={t('common:action.zoomOut')} title={t('common:action.zoomOut')} onClick={() => zoomCentered(1 / ZOOM_STEP)} disabled={zoom <= MIN_ZOOM}>
          <ZoomOut className="h-4 w-4" aria-hidden="true" />
        </Button>
        <Button size="sm" variant="ghost" className="min-w-14 tabular-nums" aria-label={t('network.zoomReset')} title={t('network.zoomReset')} onClick={zoomReset}>
          {percentFmt.format(zoom)}
        </Button>
        <Button size="icon" variant="ghost" aria-label={t('common:action.zoomIn')} title={t('common:action.zoomIn')} onClick={() => zoomCentered(ZOOM_STEP)} disabled={zoom >= MAX_ZOOM}>
          <ZoomIn className="h-4 w-4" aria-hidden="true" />
        </Button>
        <Button size="icon" variant="ghost" aria-label={t('network.fit')} title={t('network.fit')} onClick={zoomFit} disabled={layout.nodes.length === 0}>
          <Maximize2 className="h-4 w-4" aria-hidden="true" />
        </Button>
      </div>
    </div>
  );
};

export default NetworkDiagram;
