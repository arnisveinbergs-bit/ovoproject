/**
 * Pure geometry for the Gantt canvas: bar rectangles, MS Project style link routing and
 * hit-testing. Everything is in "content" pixels (x from the chart origin, y from row 0).
 */
import type { GanttLink, GanttRow } from './types';
import { msToX } from './timescale';

/** Width of the right-edge resize zone of a bar. */
export const RESIZE_ZONE = 6;
/** Horizontal run of a link before it turns vertical. */
export const LINK_GAP = 8;
/** Radius of the link handle circle right of a bar. */
export const HANDLE_R = 5;
/** Side of the progress handle triangle. */
export const PROGRESS_HANDLE = 7;
/** Pointer-to-link distance that counts as a hit. */
export const LINK_HIT = 4;

export interface BarRect {
  /** Left edge (for milestones: diamond left corner). */
  x: number;
  /** Right edge. */
  x2: number;
  /** Top of the bar area. */
  y: number;
  h: number;
  /** Row centre line. */
  cy: number;
  rowTop: number;
}

export const barHeight = (rowHeight: number): number => Math.round(rowHeight * 0.55);

export const barRect = (row: GanttRow, originMs: number, pxPerDay: number, rowHeight: number): BarRect | null => {
  if (row.startMs == null) return null;
  const h = barHeight(rowHeight);
  const rowTop = row.index * rowHeight;
  const y = rowTop + (rowHeight - h) / 2;
  const cy = rowTop + rowHeight / 2;
  if (row.milestone || row.finishMs == null || row.finishMs <= row.startMs) {
    const cx = msToX(row.startMs, originMs, pxPerDay);
    const half = h / 2;
    return { x: cx - half, x2: cx + half, y, h, cy, rowTop };
  }
  const x = msToX(row.startMs, originMs, pxPerDay);
  const x2 = Math.max(x + 2, msToX(row.finishMs, originMs, pxPerDay));
  return { x, x2, y, h, cy, rowTop };
};

export type BarZone = 'body' | 'resize' | 'handle' | 'progress';

export interface BarHit {
  row: GanttRow;
  rect: BarRect;
  zone: BarZone;
}

export const progressHandleX = (rect: BarRect, percent: number): number => rect.x + ((rect.x2 - rect.x) * Math.max(0, Math.min(100, percent))) / 100;

/** Which part of a bar (if any) the content point lies on. */
export const hitBar = (row: GanttRow, rect: BarRect, px: number, py: number, hover: boolean): BarZone | null => {
  const isMilestone = row.milestone || row.finishMs == null || row.finishMs <= row.startMs!;
  // Link handle: small circle right of the bar, only when the row is hovered.
  if (hover && !row.summary) {
    const hx = rect.x2 + HANDLE_R + 3;
    const dx = px - hx;
    const dy = py - rect.cy;
    if (dx * dx + dy * dy <= (HANDLE_R + 2) * (HANDLE_R + 2)) return 'handle';
  }
  // Progress handle: triangle under the progress end.
  if (hover && !row.summary && !isMilestone) {
    const gx = progressHandleX(rect, row.percentComplete);
    if (Math.abs(px - gx) <= PROGRESS_HANDLE && py >= rect.y + rect.h - 1 && py <= rect.y + rect.h + PROGRESS_HANDLE + 1) return 'progress';
  }
  if (py < rect.y - 1 || py > rect.y + rect.h + 1) return null;
  if (px < rect.x - 1 || px > rect.x2 + 1) return null;
  if (!row.summary && !isMilestone && px >= rect.x2 - RESIZE_ZONE && rect.x2 - rect.x > RESIZE_ZONE * 2) return 'resize';
  return 'body';
};

export interface Point {
  x: number;
  y: number;
}

export interface RoutedLink {
  link: GanttLink;
  points: Point[];
  /** Direction of the arrowhead at the last point. */
  arrow: 'right' | 'left';
}

/**
 * MS Project style orthogonal routing. Points are in content pixels.
 * FS: leave the predecessor's finish, run right, go vertical to the successor row, enter its
 * start from the left; when the successor starts left of the predecessor's finish the line
 * drops to the row boundary first, runs back left past the successor start and comes down.
 */
export const routeLink = (link: GanttLink, from: BarRect, to: BarRect, rowHeight: number): RoutedLink => {
  const dir = to.cy >= from.cy ? 1 : -1;
  const halfRow = (rowHeight / 2) * dir;
  const pts: Point[] = [];
  let arrow: 'right' | 'left' = 'right';
  switch (link.type) {
    case 'FS': {
      const sx = from.x2;
      const ex = to.x;
      pts.push({ x: sx, y: from.cy }, { x: sx + LINK_GAP, y: from.cy });
      if (ex >= sx + LINK_GAP * 2) {
        pts.push({ x: sx + LINK_GAP, y: to.cy });
      } else {
        pts.push({ x: sx + LINK_GAP, y: from.cy + halfRow }, { x: ex - LINK_GAP, y: from.cy + halfRow }, { x: ex - LINK_GAP, y: to.cy });
      }
      pts.push({ x: ex, y: to.cy });
      arrow = 'right';
      break;
    }
    case 'SS': {
      const vx = Math.min(from.x, to.x) - LINK_GAP;
      pts.push({ x: from.x, y: from.cy }, { x: vx, y: from.cy }, { x: vx, y: to.cy }, { x: to.x, y: to.cy });
      arrow = 'right';
      break;
    }
    case 'FF': {
      const vx = Math.max(from.x2, to.x2) + LINK_GAP;
      pts.push({ x: from.x2, y: from.cy }, { x: vx, y: from.cy }, { x: vx, y: to.cy }, { x: to.x2, y: to.cy });
      arrow = 'left';
      break;
    }
    case 'SF': {
      const sx = from.x;
      const ex = to.x2;
      pts.push({ x: sx, y: from.cy }, { x: sx - LINK_GAP, y: from.cy });
      if (ex + LINK_GAP * 2 <= sx) {
        pts.push({ x: sx - LINK_GAP, y: to.cy });
      } else {
        pts.push({ x: sx - LINK_GAP, y: from.cy + halfRow }, { x: ex + LINK_GAP, y: from.cy + halfRow }, { x: ex + LINK_GAP, y: to.cy });
      }
      pts.push({ x: ex, y: to.cy });
      arrow = 'left';
      break;
    }
  }
  return { link, points: pts, arrow };
};

const distToSegment = (px: number, py: number, a: Point, b: Point): number => {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  let t = len2 === 0 ? 0 : ((px - a.x) * dx + (py - a.y) * dy) / len2;
  t = Math.max(0, Math.min(1, t));
  const qx = a.x + t * dx - px;
  const qy = a.y + t * dy - py;
  return Math.sqrt(qx * qx + qy * qy);
};

/** The first routed link whose polyline passes within LINK_HIT px of the point. */
export const hitLink = (routed: readonly RoutedLink[], px: number, py: number): RoutedLink | null => {
  for (const r of routed) {
    for (let i = 1; i < r.points.length; i++) {
      if (distToSegment(px, py, r.points[i - 1]!, r.points[i]!) <= LINK_HIT) return r;
    }
  }
  return null;
};

/** Theme colours as "r g b" triplets, read from the CSS tokens in styles.css. */
export interface Palette {
  accent: string;
  accentHover: string;
  accentSoft: string;
  border: string;
  fg: string;
  fgMuted: string;
  surface: string;
  surface2: string;
  bg: string;
  danger: string;
  success: string;
}

/** Light-theme palette; also what printing uses regardless of the screen theme. */
export const LIGHT_PALETTE: Palette = {
  accent: '15 118 110',
  accentHover: '17 94 89',
  accentSoft: '204 251 241',
  border: '226 232 240',
  fg: '15 23 42',
  fgMuted: '71 85 105',
  surface: '255 255 255',
  surface2: '241 245 249',
  bg: '248 250 252',
  danger: '220 38 38',
  success: '21 128 61',
};

const TOKENS: Record<keyof Palette, string> = {
  accent: '--accent',
  accentHover: '--accent-hover',
  accentSoft: '--accent-soft',
  border: '--border',
  fg: '--fg',
  fgMuted: '--fg-muted',
  surface: '--surface',
  surface2: '--surface-2',
  bg: '--bg',
  danger: '--danger',
  success: '--success',
};

export const readPalette = (): Palette => {
  if (typeof document === 'undefined') return LIGHT_PALETTE;
  const cs = getComputedStyle(document.documentElement);
  const out = { ...LIGHT_PALETTE };
  for (const key of Object.keys(TOKENS) as (keyof Palette)[]) {
    const v = cs.getPropertyValue(TOKENS[key]).trim();
    if (/^\d+\s+\d+\s+\d+$/.test(v)) out[key] = v;
  }
  return out;
};

/** `rgb(r g b / a)` from a token triplet. */
export const rgba = (triplet: string, alpha = 1): string => (alpha >= 1 ? `rgb(${triplet})` : `rgb(${triplet} / ${alpha})`);
