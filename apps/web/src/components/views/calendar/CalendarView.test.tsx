import { TaskSchema, type Task } from '@ovoproject/core';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import '@/lib/i18n';
import CalendarView, { type CalendarViewProps } from './CalendarView';

const task = (uid: number, name: string, start: string, finish: string, over: Partial<Task> = {}): Task =>
  TaskSchema.parse({ uid, id: uid, outlineLevel: 1, name, start, finish, ...over });

const NOV = Date.UTC(2026, 10, 1);
const tasks = [
  task(1, 'Design', '2026-11-03T08:00:00', '2026-11-12T17:00:00'),
  task(2, 'Review', '2026-11-05T08:00:00', '2026-11-06T17:00:00', { critical: true }),
  task(3, 'Launch', '2026-11-20T08:00:00', '2026-11-20T08:00:00', { milestone: true }),
  task(4, 'Phase', '2026-11-02T08:00:00', '2026-11-27T17:00:00', { summary: true }),
  task(5, 'Elsewhere', '2027-03-01T08:00:00', '2027-03-05T17:00:00'),
];

const baseProps = (over: Partial<CalendarViewProps> = {}): CalendarViewProps => ({
  tasks,
  monthMs: NOV,
  onMonthChange: () => {},
  selectedUid: null,
  onSelect: () => {},
  onOpenTask: () => {},
  localeTag: 'en',
  weekStartsOn: 1,
  isNonWorkingDay: (ms) => [0, 6].includes(new Date(ms).getUTCDay()),
  showCritical: true,
  todayMs: Date.UTC(2026, 10, 25),
  ...over,
});

describe('CalendarView', () => {
  it('renders the month label, weekday names and the bars of the month', () => {
    render(<CalendarView {...baseProps()} />);
    expect(screen.getByRole('heading', { name: 'November 2026' })).toBeInTheDocument();
    expect(screen.getByText('Mon')).toBeInTheDocument();
    // "Design" spans two week rows (3–8 and 9–12), so it appears twice.
    expect(screen.getAllByRole('button', { name: 'Design' })).toHaveLength(2);
    expect(screen.getAllByRole('button', { name: 'Review' })).toHaveLength(1);
    expect(screen.getAllByRole('button', { name: 'Launch' })).toHaveLength(1);
    expect(screen.getAllByRole('button', { name: 'Phase' }).length).toBeGreaterThanOrEqual(4);
    // A task outside the month is not rendered at all.
    expect(screen.queryByRole('button', { name: 'Elsewhere' })).toBeNull();
    // The critical task is red, the plain one accent.
    expect(screen.getByRole('button', { name: 'Review' })).toHaveClass('bg-danger');
    expect(screen.getAllByRole('button', { name: 'Design' })[0]).toHaveClass('bg-accent');
  });

  it('navigates months and reports selection', () => {
    const onMonthChange = vi.fn();
    const onSelect = vi.fn();
    const onOpenTask = vi.fn();
    render(<CalendarView {...baseProps({ onMonthChange, onSelect, onOpenTask })} />);
    fireEvent.click(screen.getByRole('button', { name: 'Next month' }));
    expect(onMonthChange).toHaveBeenCalledWith(Date.UTC(2026, 11, 1));
    fireEvent.click(screen.getByRole('button', { name: 'Previous month' }));
    expect(onMonthChange).toHaveBeenCalledWith(Date.UTC(2026, 9, 1));
    fireEvent.click(screen.getByRole('button', { name: 'Today' }));
    expect(onMonthChange).toHaveBeenLastCalledWith(NOV);
    const bar = screen.getByRole('button', { name: 'Review' });
    fireEvent.click(bar);
    expect(onSelect).toHaveBeenCalledWith(2);
    fireEvent.doubleClick(bar);
    expect(onOpenTask).toHaveBeenCalledWith(2);
  });

  it('collapses overflowing bars into a "+N more" marker with a popover', () => {
    // The grid is 800 px tall in jsdom minus the header rows; shrink it by stacking many tasks on one day.
    const many = Array.from({ length: 12 }, (_, i) => task(100 + i, `Busy ${i}`, '2026-11-10T08:00:00', '2026-11-10T17:00:00'));
    const onSelect = vi.fn();
    render(<CalendarView {...baseProps({ tasks: many, onSelect })} />);
    const more = screen.getAllByRole('button', { name: /more/ });
    expect(more.length).toBe(1);
    fireEvent.click(more[0]!);
    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveAccessibleName(/Tuesday, November 10/);
    fireEvent.click(screen.getByRole('button', { name: 'Busy 11' }));
    expect(onSelect).toHaveBeenCalledWith(111);
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});
