/** Print settings and page geometry (CSS px at 96 dpi). */

import type { ViewKind } from '@ovoproject/core';

export type PaperId = 'a4' | 'a3' | 'letter' | 'legal';
/** Table and chart, table only, or chart only ("chart" is the Gantt or the usage details). */
export type PrintContent = 'both' | 'table' | 'gantt';
/** Which page layout a view prints with. */
export type PrintKind = 'gantt' | 'usage' | 'network' | 'calendar' | 'timeline';

export const printKindOf = (view: ViewKind): PrintKind => {
  switch (view) {
    case 'taskUsage':
    case 'resourceUsage':
      return 'usage';
    case 'network':
    case 'calendar':
    case 'timeline':
      return view;
    default:
      return 'gantt';
  }
};

export interface PrintSettings {
  content: PrintContent;
  paper: PaperId;
  landscape: boolean;
  fitWidth: boolean;
  dates: 'all' | 'range';
  from: string; // YYYY-MM-DD
  to: string;
  title: string;
}

const MM: Record<PaperId, [number, number]> = {
  a4: [210, 297],
  a3: [297, 420],
  letter: [215.9, 279.4],
  legal: [215.9, 355.6],
};
export const PAPERS: PaperId[] = ['a4', 'a3', 'letter', 'legal'];
export const PAGE_MARGIN_MM = 10;
export const PAGE_HEADER_PX = 40;
export const PAGE_FOOTER_PX = 18;

export const mmToPx = (mm: number) => (mm / 25.4) * 96;

const DAY_MS = 86_400_000;

/**
 * Time span to print: the data's own extent, or the chosen range; a day on either side
 * and a 30-day minimum so an empty plan still gets a timescale.
 */
export const printSpan = (
  minMs: number,
  maxMs: number,
  s: Pick<PrintSettings, 'dates' | 'from' | 'to'>,
  localToMs: (local: string) => number,
): { min: number; max: number } => {
  let min = minMs;
  let max = maxMs;
  if (s.dates === 'range') {
    min = localToMs(`${s.from}T00:00:00`);
    max = localToMs(`${s.to}T23:59:59`);
  }
  if (!Number.isFinite(min)) min = Date.now();
  if (!Number.isFinite(max) || max <= min) max = min + 30 * DAY_MS;
  return { min, max };
};

/** Printable area of a page in CSS pixels. */
export const pageArea = (
  s: Pick<PrintSettings, 'paper' | 'landscape'>,
): { width: number; height: number } => {
  const [w, h] = MM[s.paper];
  const [pw, ph] = s.landscape ? [h, w] : [w, h];
  return {
    width: Math.floor(mmToPx(pw - 2 * PAGE_MARGIN_MM)),
    height: Math.floor(mmToPx(ph - 2 * PAGE_MARGIN_MM)),
  };
};

export const pageCss = (s: Pick<PrintSettings, 'paper' | 'landscape'>): string =>
  `@page { size: ${s.paper.toUpperCase()} ${s.landscape ? 'landscape' : 'portrait'}; margin: ${PAGE_MARGIN_MM}mm; }`;

export const defaultPrintSettings = (title: string, from: string, to: string): PrintSettings => ({
  content: 'both',
  paper: 'a4',
  landscape: true,
  fitWidth: true,
  dates: 'all',
  from,
  to,
  title,
});
