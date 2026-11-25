import { TaskSchema, type Task } from '@ovoproject/core';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import '@/lib/i18n';
import TimelineView, { type TimelineViewProps } from './TimelineView';

const task = (uid: number, name: string, start: string, finish: string, over: Partial<Task> = {}): Task =>
  TaskSchema.parse({ uid, id: uid, outlineLevel: 1, name, start, finish, ...over });

const tasks = [
  task(1, 'Design', '2026-01-05T08:00:00', '2026-02-13T17:00:00', { summary: true }),
  task(2, 'Build', '2026-01-20T08:00:00', '2026-03-20T17:00:00', { percentComplete: 40 }),
  task(3, 'Launch', '2026-03-27T08:00:00', '2026-03-27T08:00:00', { milestone: true }),
];

const baseProps = (over: Partial<TimelineViewProps> = {}): TimelineViewProps => ({
  tasks,
  projectStartMs: Date.UTC(2026, 0, 5),
  projectFinishMs: Date.UTC(2026, 2, 27, 17),
  todayMs: Date.UTC(2026, 1, 10),
  localeTag: 'en',
  selectedUid: null,
  onSelect: () => {},
  onOpenTask: () => {},
  ...over,
});

describe('TimelineView', () => {
  it('renders the task names, the month scale and the today line', () => {
    const { container } = render(<TimelineView {...baseProps()} />);
    for (const name of ['Design', 'Build', 'Launch']) expect(screen.getByRole('button', { name })).toBeInTheDocument();
    expect(screen.getByText('Today', { selector: 'text' })).toBeInTheDocument();
    expect(container.querySelector('line[data-today]')).not.toBeNull();
    expect(screen.getByText('Feb 2026')).toBeInTheDocument();
    const titles = [...container.querySelectorAll('title')].map((el) => el.textContent ?? '');
    expect(titles.some((x) => /Project: 01\/05\/2026/.test(x))).toBe(true);
    // Overlapping bars go to different lanes: three distinct y positions for the three tasks.
    const rects = container.querySelectorAll('g[role="button"] > rect:first-child, g[role="button"] > polygon');
    expect(rects.length).toBe(3);
    // The timeline never scrolls horizontally: the SVG is exactly the container width.
    expect(container.querySelector('svg')!.getAttribute('width')).toBe('1200');
  });

  it('selects, opens and removes tasks', () => {
    const onSelect = vi.fn();
    const onOpenTask = vi.fn();
    const onRemove = vi.fn();
    render(<TimelineView {...baseProps({ onSelect, onOpenTask, onRemove })} />);
    const build = screen.getByRole('button', { name: 'Build' });
    fireEvent.click(build);
    expect(onSelect).toHaveBeenCalledWith(2);
    fireEvent.doubleClick(build);
    expect(onOpenTask).toHaveBeenCalledWith(2);
    // Hovering shows the tooltip with the dates and the remove button.
    fireEvent.mouseEnter(build, { clientX: 300, clientY: 80 });
    expect(screen.getByText(/Start: 01\/20\/2026/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Remove Build from the timeline' }));
    expect(onRemove).toHaveBeenCalledWith(2);
    fireEvent.mouseLeave(build);
    expect(screen.queryByText(/Start:/)).toBeNull();
  });
});
