/** Print settings and page geometry (CSS px at 96 dpi). */

export type PaperId = 'a4' | 'a3' | 'letter' | 'legal';
export type PrintContent = 'both' | 'table' | 'gantt';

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
