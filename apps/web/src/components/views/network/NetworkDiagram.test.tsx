import { TaskSchema, type Relation, type Task } from '@ovoproject/core';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import '@/lib/i18n';
import NetworkDiagram, { type NetworkDiagramProps } from './NetworkDiagram';
import { COL_PITCH } from './layout';

interface Call {
  name: string;
  args: unknown[];
}
const calls: Call[] = [];
const named = (name: string) => calls.filter((c) => c.name === name);

const makeContext = () => {
  const base: Record<string, unknown> = { measureText: (s: string) => ({ width: s.length * 6 }) };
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

const task = (uid: number, name: string, over: Partial<Task> = {}): Task =>
  TaskSchema.parse({ uid, id: uid, outlineLevel: 1, name, start: '2026-01-05T08:00:00', finish: '2026-01-09T17:00:00', ...over });
const fs = (predecessorUid: number, successorUid: number): Relation => ({ predecessorUid, successorUid, type: 'FS', lag: { minutes: 0, unit: 'd' } });

const tasks = [task(1, 'Design'), task(2, 'Build', { critical: true }), task(3, 'Ship', { milestone: true, percentComplete: 100 })];
const relations = [fs(1, 2), fs(2, 3)];

const baseProps = (over: Partial<NetworkDiagramProps> = {}): NetworkDiagramProps => ({
  tasks,
  relations,
  selectedUid: null,
  onSelect: () => {},
  onOpenTask: () => {},
  localeTag: 'en',
  showCritical: true,
  fmtDate: (ms) => new Date(ms).toISOString().slice(0, 10),
  fmtDuration: () => '5 d',
  ...over,
});

const bodyOf = (container: HTMLElement) => container.querySelector('.overflow-auto') as HTMLDivElement;

describe('NetworkDiagram', () => {
  it('draws a box with text for every task and the links between them', async () => {
    render(<NetworkDiagram {...baseProps()} />);
    await waitFor(() => expect(named('fillText').some((c) => /Design/.test(String(c.args[0])))).toBe(true));
    expect(named('fillText').some((c) => /Build/.test(String(c.args[0])))).toBe(true);
    // Three boxes (arcTo x4 each) and two links with arrowheads.
    expect(named('arcTo').length).toBe(12);
    expect(named('stroke').length).toBeGreaterThanOrEqual(5);
    expect(screen.getByRole('img')).toHaveAccessibleName(/3 tasks/);
  });

  it('selects the task under a click and opens it on double click', async () => {
    const onSelect = vi.fn();
    const onOpenTask = vi.fn();
    const { container } = render(<NetworkDiagram {...baseProps({ onSelect, onOpenTask })} />);
    await waitFor(() => expect(named('fillText').length).toBeGreaterThan(0));
    const body = bodyOf(container);
    // Node 2 sits in column 1 at zoom 1: x 240..420, y 0..72.
    fireEvent.pointerDown(body, { clientX: COL_PITCH + 20, clientY: 20, button: 0, pointerId: 1 });
    fireEvent.pointerUp(body, { clientX: COL_PITCH + 20, clientY: 20, button: 0, pointerId: 1 });
    expect(onSelect).toHaveBeenCalledWith(2);
    // Empty space selects nothing.
    fireEvent.pointerDown(body, { clientX: 200, clientY: 300, button: 0, pointerId: 2 });
    fireEvent.pointerUp(body, { clientX: 200, clientY: 300, button: 0, pointerId: 2 });
    expect(onSelect).toHaveBeenCalledTimes(1);
    fireEvent.dblClick(body, { clientX: 20, clientY: 20 });
    expect(onOpenTask).toHaveBeenCalledWith(1);
  });

  it('zooms with the toolbar and only draws visible nodes', async () => {
    const many = Array.from({ length: 400 }, (_, i) => task(i + 1, `Task ${i + 1}`));
    render(<NetworkDiagram {...baseProps({ tasks: many, relations: [] })} />);
    await waitFor(() => expect(named('fillText').some((c) => /Task 1\b/.test(String(c.args[0])))).toBe(true));
    // 400 parallel tasks share column 0; 800 px tall body shows about 9 rows.
    expect(named('fillText').some((c) => /Task 300\b/.test(String(c.args[0])))).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'Zoom in' }));
    expect(screen.getByRole('button', { name: /Reset zoom/ })).toHaveTextContent('125%');
    fireEvent.click(screen.getByRole('button', { name: /Reset zoom/ }));
    expect(screen.getByRole('button', { name: /Reset zoom/ })).toHaveTextContent('100%');
  });
});
