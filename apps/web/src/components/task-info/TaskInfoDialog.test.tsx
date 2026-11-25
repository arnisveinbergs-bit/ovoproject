import { parseProjectDocument } from '@ovoproject/core';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import '@/lib/i18n';
import { setLocale } from '@/lib/i18n';
import { session } from '@/app/store';
import { TaskInfoDialog } from './TaskInfoDialog';
import { useTaskInfoDialog } from './useTaskInfoDialog';

const makeDoc = () =>
  parseProjectDocument({
    project: { minutesPerDay: 480, minutesPerWeek: 2400, daysPerMonth: 20, startDate: '2026-01-05T08:00:00' },
    tasks: [
      { uid: 0, id: 0, name: 'Plan', outlineLevel: 0, summary: true },
      { uid: 1, id: 1, name: 'Design', outlineLevel: 1, parentUid: 0, start: '2026-01-05T08:00:00', finish: '2026-01-09T17:00:00', duration: { minutes: 2400, unit: 'd' } },
      { uid: 2, id: 2, name: 'Sketch', outlineLevel: 1, parentUid: 0, start: '2026-01-05T08:00:00', finish: '2026-01-09T17:00:00', duration: { minutes: 2400, unit: 'd' }, percentComplete: 50 },
      { uid: 3, id: 3, name: 'Review', outlineLevel: 1, parentUid: 0, start: '2026-01-12T08:00:00', finish: '2026-01-16T17:00:00', duration: { minutes: 4800, unit: 'd' }, notes: 'Check twice' },
    ],
    relations: [{ predecessorUid: 2, successorUid: 3, type: 'SS', lag: { minutes: 480, unit: 'd' } }],
    calendars: [{ uid: 1, name: 'Standard', days: Array.from({ length: 7 }, (_, i) => ({ type: i < 5 ? 'working' : 'nonWorking', hours: i < 5 ? [{ from: '08:00', to: '17:00' }] : [] })) }],
  });

const user = userEvent.setup({ pointerEventsCheck: 0 });

const openDialog = (uid: number) => {
  const onOpenChange = vi.fn();
  render(<TaskInfoDialog uid={uid} open onOpenChange={onOpenChange} />);
  return onOpenChange;
};

describe('TaskInfoDialog', () => {
  beforeEach(async () => {
    await setLocale('en');
    session.replace(makeDoc());
  });

  it('shows the task name and the title', () => {
    openDialog(3);
    expect(screen.getByRole('dialog', { name: 'Task information — Review' })).toBeInTheDocument();
    expect(screen.getByLabelText('Task name')).toHaveValue('Review');
    expect(screen.getByLabelText('Duration')).toHaveValue('10 d');
    expect(screen.getByLabelText('Start')).toHaveValue('2026-01-12T08:00');
  });

  it('commits a duration typed in the current locale on blur', () => {
    openDialog(3);
    const input = screen.getByLabelText('Duration');
    fireEvent.change(input, { target: { value: '3d' } });
    fireEvent.blur(input);
    const task = session.doc.tasks.find((t) => t.uid === 3)!;
    expect(task.duration).toEqual({ minutes: 1440, unit: 'd' });
    expect(task.estimated).toBe(false);
    expect(session.undoLabel).toBe('Change duration');
    expect(input).toHaveValue('3 d');
  });

  it('keeps invalid durations and shows an error', () => {
    openDialog(3);
    const input = screen.getByLabelText('Duration');
    fireEvent.change(input, { target: { value: 'soon' } });
    fireEvent.blur(input);
    expect(screen.getByRole('alert')).toHaveTextContent('Enter a duration such as 3d, 2w or 4h.');
    expect(session.doc.tasks.find((t) => t.uid === 3)!.duration).toEqual({ minutes: 4800, unit: 'd' });
  });

  it('renames the task on Enter and % complete on blur', () => {
    openDialog(3);
    const name = screen.getByLabelText('Task name');
    fireEvent.change(name, { target: { value: 'Final review' } });
    fireEvent.keyDown(name, { key: 'Enter' });
    expect(session.doc.tasks.find((t) => t.uid === 3)!.name).toBe('Final review');
    expect(screen.getByRole('dialog', { name: 'Task information — Final review' })).toBeInTheDocument();
    const percent = screen.getByLabelText('% complete');
    fireEvent.change(percent, { target: { value: '25' } });
    fireEvent.blur(percent);
    expect(session.doc.tasks.find((t) => t.uid === 3)!.percentComplete).toBe(25);
  });

  it('adds a predecessor by typing its ID', async () => {
    openDialog(3);
    await user.click(screen.getByRole('tab', { name: 'Predecessors' }));
    const table = screen.getByRole('table');
    expect(within(table).getByText('Sketch')).toBeInTheDocument();
    expect(screen.getByLabelText('Lag of predecessor 2')).toHaveValue('+1 d');
    const input = screen.getByPlaceholderText('Task ID, e.g. 3 or 3SS+2d');
    fireEvent.change(input, { target: { value: '1' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(session.doc.relations).toContainEqual({ predecessorUid: 1, successorUid: 3, type: 'FS', lag: { minutes: 0, unit: 'd' } });
    expect(within(table).getByText('Design')).toBeInTheDocument();
    expect(input).toHaveValue('');
  });

  it('shows the cycle error when a link would be circular', async () => {
    openDialog(2);
    await user.click(screen.getByRole('tab', { name: 'Predecessors' }));
    const input = screen.getByPlaceholderText('Task ID, e.g. 3 or 3SS+2d');
    fireEvent.change(input, { target: { value: '3' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(screen.getByRole('alert')).toHaveTextContent('This link would create a circular dependency.');
    expect(session.doc.relations).toHaveLength(1);
    fireEvent.change(input, { target: { value: '99' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(screen.getByRole('alert')).toHaveTextContent('There is no task with ID 99.');
  });

  it('edits link type and lag, and removes a link', async () => {
    openDialog(3);
    await user.click(screen.getByRole('tab', { name: 'Predecessors' }));
    fireEvent.change(screen.getByLabelText('Link type of predecessor 2'), { target: { value: 'FF' } });
    expect(session.doc.relations[0]!.type).toBe('FF');
    const lag = screen.getByLabelText('Lag of predecessor 2');
    fireEvent.change(lag, { target: { value: '-2d' } });
    fireEvent.blur(lag);
    expect(session.doc.relations[0]!.lag).toEqual({ minutes: -960, unit: 'd' });
    await user.click(screen.getByRole('button', { name: 'Remove predecessor 2' }));
    expect(session.doc.relations).toHaveLength(0);
    expect(screen.getByText('This task has no predecessors.')).toBeInTheDocument();
  });

  it('sets constraint, deadline, calendar and notes from the other tabs', async () => {
    openDialog(3);
    await user.click(screen.getByRole('tab', { name: 'Advanced' }));
    expect(screen.getByLabelText('Constraint date')).toBeDisabled();
    fireEvent.change(screen.getByLabelText('Constraint type'), { target: { value: 'mustStartOn' } });
    let task = session.doc.tasks.find((t) => t.uid === 3)!;
    expect(task.constraintType).toBe('mustStartOn');
    expect(task.constraintDate).toBe('2026-01-12T08:00:00');
    expect(screen.getByLabelText('Constraint date')).toBeEnabled();
    const deadline = screen.getByLabelText('Deadline');
    fireEvent.change(deadline, { target: { value: '2026-02-01T17:00' } });
    fireEvent.blur(deadline);
    fireEvent.change(screen.getByLabelText('Task calendar'), { target: { value: '1' } });
    task = session.doc.tasks.find((t) => t.uid === 3)!;
    expect(task.deadline).toBe('2026-02-01T17:00:00');
    expect(task.calendarUid).toBe(1);
    await user.click(screen.getByRole('button', { name: 'Clear deadline' }));
    expect(session.doc.tasks.find((t) => t.uid === 3)!.deadline).toBeNull();

    await user.click(screen.getByRole('tab', { name: 'Notes' }));
    const notes = screen.getByRole('textbox', { name: 'Notes' });
    expect(notes).toHaveValue('Check twice');
    fireEvent.change(notes, { target: { value: '' } });
    fireEvent.blur(notes);
    expect(session.doc.tasks.find((t) => t.uid === 3)!.notes).toBeNull();
  });

  it('closes itself when the task disappears', () => {
    const onOpenChange = openDialog(3);
    act(() => {
      session.update('remove', (d) => {
        d.tasks = d.tasks.filter((t) => t.uid !== 3);
      });
    });
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it('useTaskInfoDialog opens the dialog for a uid', async () => {
    const Host = () => {
      const { open, element } = useTaskInfoDialog();
      return (
        <>
          <button type="button" onClick={() => open(2)}>
            info
          </button>
          {element}
        </>
      );
    };
    render(<Host />);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'info' }));
    expect(screen.getByRole('dialog', { name: 'Task information — Sketch' })).toBeInTheDocument();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});
