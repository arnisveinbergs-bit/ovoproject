import { act, fireEvent, render, waitFor } from '@testing-library/react';
import { createRef } from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import '@/lib/i18n';
import GanttChart from './GanttChart';
import { ZOOM_LEVELS } from './timescale';
import type { GanttChartHandle, GanttChartProps, GanttLink, GanttRow } from './types';

// ---- canvas recording stub -------------------------------------------------------------

interface Call {
  name: string;
  args: unknown[];
}
const calls: Call[] = [];
const named = (name: string) => calls.filter((c) => c.name === name);

const makeContext = () => {
  const base: Record<string, unknown> = {
    measureText: (s: string) => ({ width: s.length * 6 }),
  };
  return new Proxy(base, {
    get(target, prop) {
      if (prop in target) return target[prop as string];
      if (typeof prop !== 'string') return undefined;
      return (...args: unknown[]) => {
        calls.push({ name: prop, args });
      };
    },
    set(target, prop, value) {
      target[prop as string] = value;
      return true;
    },
  });
};

beforeAll(() => {
  // jsdom has no PointerEvent: a MouseEvent subclass carrying pointerId is enough for the renderer.
  if (typeof window.PointerEvent === 'undefined') {
    class PointerEventPolyfill extends MouseEvent {
      pointerId: number;
      constructor(type: string, init: PointerEventInit = {}) {
        super(type, init);
        this.pointerId = init.pointerId ?? 0;
      }
    }
    (window as unknown as { PointerEvent: unknown }).PointerEvent = PointerEventPolyfill;
  }
  HTMLCanvasElement.prototype.getContext = vi.fn(() => makeContext() as unknown as CanvasRenderingContext2D) as unknown as typeof HTMLCanvasElement.prototype.getContext;
});

beforeEach(() => {
  calls.length = 0;
});

afterEach(() => {
  vi.restoreAllMocks();
});

// ---- fixtures ------------------------------------------------------------------------------

const D = (y: number, m: number, day: number) => Date.UTC(y, m - 1, day);
const ORIGIN = D(2026, 1, 1);
const ZOOM = ZOOM_LEVELS.find((z) => z.id === 'weeks-days')!; // 48 px/day
const ROW = 28;

const row = (uid: number, index: number, name: string, start: number, finish: number, extra: Partial<GanttRow> = {}): GanttRow => ({
  uid,
  index,
  name,
  summary: false,
  milestone: false,
  critical: false,
  active: true,
  manual: false,
  startMs: start,
  finishMs: finish,
  percentComplete: 0,
  outlineLevel: 1,
  ...extra,
});

const rows: GanttRow[] = [
  row(1, 0, 'Design', D(2026, 1, 5), D(2026, 1, 9), { label: 'Anna', percentComplete: 50 }),
  row(2, 1, 'Review', D(2026, 1, 12), D(2026, 1, 16)),
  row(3, 2, 'Ship', D(2026, 1, 16), D(2026, 1, 16), { milestone: true }),
];
const links: GanttLink[] = [
  { fromUid: 1, toUid: 2, type: 'FS', critical: false },
  { fromUid: 2, toUid: 3, type: 'FS', critical: true },
];

const baseProps = (over: Partial<GanttChartProps> = {}): GanttChartProps => ({
  rows,
  links,
  zoom: ZOOM,
  originMs: ORIGIN,
  endMs: D(2026, 3, 1),
  rowHeight: ROW,
  headerHeight: 48,
  selectedUid: null,
  todayMs: D(2026, 1, 7),
  calendar: { isNonWorkingDay: (ms) => [0, 6].includes(new Date(ms).getUTCDay()) },
  scrollTop: 0,
  onScrollTop: () => {},
  localeTag: 'en',
  weekStartsOn: 1,
  ...over,
});

const bodyOf = (container: HTMLElement) => container.querySelector('.overflow-auto') as HTMLDivElement;

// Bar of row 0: 4 days from the origin at 48 px/day -> x 192..384, centred in row 0 (y 14).
const BAR_X = 250;
const BAR_Y = 14;

describe('GanttChart', () => {
  it('draws bars, labels and links for the visible rows', async () => {
    render(<GanttChart {...baseProps()} />);
    await waitFor(() => expect(named('fillText').some((c) => c.args[0] === 'Anna')).toBe(true));
    // Two rounded bars (arcTo x4 each) plus a diamond, and every link is stroked.
    expect(named('arcTo').length).toBeGreaterThanOrEqual(8);
    expect(named('stroke').length).toBeGreaterThan(0);
    expect(named('lineTo').length).toBeGreaterThan(links.length * 3);
    // Header labels are drawn too ("Jan 2026" is not in the header at this zoom, weeks are).
    expect(named('fillText').some((c) => typeof c.args[0] === 'string' && /Jan/.test(c.args[0] as string))).toBe(true);
  });

  it('skips rows outside the viewport', async () => {
    const many: GanttRow[] = Array.from({ length: 200 }, (_, i) => row(i + 1, i, `T${i}`, D(2026, 1, 5), D(2026, 1, 9), { label: `L${i}` }));
    render(<GanttChart {...baseProps({ rows: many, links: [], scrollTop: 0 })} />);
    await waitFor(() => expect(named('fillText').some((c) => c.args[0] === 'L0')).toBe(true));
    // 800 px tall body / 28 px rows: about 29 rows visible, row 100 is far below.
    expect(named('fillText').some((c) => c.args[0] === 'L100')).toBe(false);
  });

  it('selects the task under a click', async () => {
    const onSelect = vi.fn();
    const { container } = render(<GanttChart {...baseProps({ onSelect })} />);
    await waitFor(() => expect(named('fill').length).toBeGreaterThan(0));
    const body = bodyOf(container);
    fireEvent.pointerDown(body, { clientX: BAR_X, clientY: BAR_Y, button: 0, pointerId: 1 });
    fireEvent.pointerUp(body, { clientX: BAR_X, clientY: BAR_Y, button: 0, pointerId: 1 });
    expect(onSelect).toHaveBeenCalledWith(1);
    // Clicking an empty part of row 1 selects that row.
    fireEvent.pointerDown(body, { clientX: 40, clientY: ROW + 14, button: 0, pointerId: 1 });
    fireEvent.pointerUp(body, { clientX: 40, clientY: ROW + 14, button: 0, pointerId: 1 });
    expect(onSelect).toHaveBeenLastCalledWith(2);
  });

  it('opens a task on double click and reports a bar move', async () => {
    const onOpenTask = vi.fn();
    const onMoveTask = vi.fn();
    const { container } = render(<GanttChart {...baseProps({ onOpenTask, onMoveTask })} />);
    await waitFor(() => expect(named('fill').length).toBeGreaterThan(0));
    const body = bodyOf(container);
    fireEvent.dblClick(body, { clientX: BAR_X, clientY: BAR_Y });
    expect(onOpenTask).toHaveBeenCalledWith(1);
    // Drag the bar two days (96 px) to the right.
    fireEvent.pointerDown(body, { clientX: BAR_X, clientY: BAR_Y, button: 0, pointerId: 2 });
    fireEvent.pointerMove(body, { clientX: BAR_X + 40, clientY: BAR_Y, pointerId: 2 });
    fireEvent.pointerMove(body, { clientX: BAR_X + 96, clientY: BAR_Y, pointerId: 2 });
    fireEvent.pointerUp(body, { clientX: BAR_X + 96, clientY: BAR_Y, button: 0, pointerId: 2 });
    expect(onMoveTask).toHaveBeenCalledWith(1, D(2026, 1, 7));
  });

  it('reports vertical wheel scrolling through onScrollTop', async () => {
    const onScrollTop = vi.fn();
    const many: GanttRow[] = Array.from({ length: 100 }, (_, i) => row(i + 1, i, `T${i}`, D(2026, 1, 5), D(2026, 1, 9)));
    const { container } = render(<GanttChart {...baseProps({ rows: many, links: [], onScrollTop })} />);
    const body = bodyOf(container);
    fireEvent.wheel(body, { deltaY: 120 });
    expect(onScrollTop).toHaveBeenCalledWith(120);
    expect(body.scrollTop).toBe(120);
    // Ctrl + wheel is left to the parent (zoom).
    onScrollTop.mockClear();
    fireEvent.wheel(body, { deltaY: 120, ctrlKey: true });
    expect(onScrollTop).not.toHaveBeenCalled();
  });

  it('follows the controlled scrollTop prop', () => {
    const many: GanttRow[] = Array.from({ length: 100 }, (_, i) => row(i + 1, i, `T${i}`, D(2026, 1, 5), D(2026, 1, 9)));
    const { container, rerender } = render(<GanttChart {...baseProps({ rows: many, links: [], scrollTop: 0 })} />);
    const body = bodyOf(container);
    rerender(<GanttChart {...baseProps({ rows: many, links: [], scrollTop: 280 })} />);
    expect(body.scrollTop).toBe(280);
  });

  it('exposes scrollToRow and horizontal scrolling through the handle', () => {
    const onScrollTop = vi.fn();
    const ref = createRef<GanttChartHandle>();
    const many: GanttRow[] = Array.from({ length: 100 }, (_, i) => row(i + 1, i, `T${i}`, D(2026, 1, 5), D(2026, 1, 9)));
    const { container } = render(<GanttChart ref={ref} {...baseProps({ rows: many, links: [], onScrollTop })} />);
    const body = bodyOf(container);
    act(() => ref.current!.scrollToRow(5));
    expect(body.scrollTop).toBe(5 * ROW);
    expect(onScrollTop).toHaveBeenCalledWith(5 * ROW);
    act(() => ref.current!.scrollToMs(D(2026, 1, 11), 'start'));
    expect(ref.current!.getScrollLeft()).toBe(480);
    act(() => ref.current!.setScrollLeft(96));
    expect(body.scrollLeft).toBe(96);
  });
});
