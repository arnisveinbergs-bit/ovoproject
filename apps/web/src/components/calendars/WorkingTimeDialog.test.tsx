import { parseProjectDocument } from '@ovoproject/core';
import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import '@/lib/i18n';
import { setLocale } from '@/lib/i18n';
import { session } from '@/app/store';
import { WorkingTimeDialog } from './WorkingTimeDialog';

const makeDoc = () =>
  parseProjectDocument({
    project: { minutesPerDay: 480, minutesPerWeek: 2400, daysPerMonth: 20, startDate: '2026-01-05T08:00:00', defaultCalendarUid: 1 },
    tasks: [
      { uid: 0, id: 0, name: 'Plan', outlineLevel: 0, summary: true },
      { uid: 1, id: 1, name: 'Design', outlineLevel: 1, parentUid: 0, start: '2026-01-05T08:00:00', finish: '2026-01-05T17:00:00', duration: { minutes: 480, unit: 'd' } },
    ],
    resources: [{ uid: 1, id: 1, name: 'Anna', calendarUid: 2 }],
    calendars: [
      { uid: 1, name: 'Standard', days: Array.from({ length: 7 }, (_, i) => ({ type: i < 5 ? 'working' : 'nonWorking', hours: i < 5 ? [{ from: '08:00', to: '17:00' }] : [] })) },
      { uid: 2, name: 'Anna', baseUid: 1, resourceUid: 1, days: Array.from({ length: 7 }, () => ({ type: 'default', hours: [] })) },
    ],
  });

const user = userEvent.setup({ pointerEventsCheck: 0 });

describe('WorkingTimeDialog', () => {
  beforeEach(async () => {
    await setLocale('en');
    session.replace(makeDoc());
  });

  it('lists the calendars and reschedules when Monday becomes non-working', () => {
    render(<WorkingTimeDialog open onOpenChange={vi.fn()} />);
    const select = screen.getByLabelText('For calendar');
    expect(select).toHaveValue('1');
    expect(screen.getByRole('option', { name: 'Anna (resource)' })).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Type of Monday'), { target: { value: 'nonWorking' } });
    expect(session.doc.calendars[0]!.days[0]).toEqual({ type: 'nonWorking', hours: [] });
    expect(session.doc.tasks.find((t) => t.uid === 1)!.start).toBe('2026-01-06T08:00:00');
    expect(session.undoLabel).toBe('Change working day');
  });

  it('turns the selected day into a non-working exception', async () => {
    render(<WorkingTimeDialog open onOpenChange={vi.fn()} />);
    await user.click(screen.getByRole('button', { name: '07/01/2026' }));
    expect(screen.getByText('Working time: 08:00–17:00')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Set non-working' }));
    expect(session.doc.calendars[0]!.exceptions).toEqual([{ name: null, from: '2026-01-07', to: '2026-01-07', working: false, hours: [], recurrence: null }]);
    expect(screen.getByText('Non-working day')).toBeInTheDocument();
    expect(session.undoLabel).toBe('Change exception');
  });

  it('creates a calendar and refuses to delete one in use', async () => {
    render(<WorkingTimeDialog open onOpenChange={vi.fn()} />);
    await user.click(screen.getByRole('button', { name: 'Delete calendar' }));
    expect(session.doc.calendars).toHaveLength(2);
    await user.click(screen.getByRole('button', { name: 'New calendar…' }));
    fireEvent.change(screen.getByLabelText('Name of the new calendar'), { target: { value: 'Night shift' } });
    await user.click(screen.getByRole('button', { name: 'Create' }));
    expect(session.doc.calendars.map((c) => c.name)).toEqual(['Standard', 'Anna', 'Night shift']);
    expect(screen.getByLabelText('For calendar')).toHaveValue('3');
  });
});
