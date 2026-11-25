import { parseProjectDocument } from '@ovoproject/core';
import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import '@/lib/i18n';
import { setLocale } from '@/lib/i18n';
import { session } from '@/app/store';
import { TaskInfoDialog } from './TaskInfoDialog';

const makeDoc = () =>
  parseProjectDocument({
    project: { minutesPerDay: 480, minutesPerWeek: 2400, daysPerMonth: 20, startDate: '2026-01-05T08:00:00', defaultCalendarUid: 1, currencyCode: 'EUR' },
    tasks: [
      { uid: 0, id: 0, name: 'Plan', outlineLevel: 0, summary: true },
      { uid: 1, id: 1, name: 'Design', outlineLevel: 1, parentUid: 0, start: '2026-01-05T08:00:00', finish: '2026-01-05T17:00:00', duration: { minutes: 480, unit: 'd' } },
    ],
    resources: [
      { uid: 1, id: 1, name: 'Anna', costRateTables: [[{ standardRate: 50 }]] },
      { uid: 2, id: 2, name: 'Steel', type: 'material', materialLabel: 'kg' },
    ],
    calendars: [{ uid: 1, name: 'Standard', days: Array.from({ length: 7 }, (_, i) => ({ type: i < 5 ? 'working' : 'nonWorking', hours: i < 5 ? [{ from: '08:00', to: '17:00' }] : [] })) }],
  });

const user = userEvent.setup({ pointerEventsCheck: 0 });

describe('ResourcesTab', () => {
  beforeEach(async () => {
    await setLocale('en');
    session.replace(makeDoc());
  });

  it('assigns a resource, shows its work and changes the units', async () => {
    render(<TaskInfoDialog uid={1} open onOpenChange={vi.fn()} />);
    await user.click(screen.getByRole('tab', { name: 'Resources' }));
    expect(screen.getByText('No resources are assigned to this task.')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Resource to assign'), { target: { value: '1' } });
    const a = session.doc.assignments[0]!;
    expect(a).toMatchObject({ taskUid: 1, resourceUid: 1, units: 100 });
    expect(session.undoLabel).toBe('Assign resource');
    const table = screen.getByRole('table');
    expect(within(table).getByText('Anna')).toBeInTheDocument();
    expect(within(table).getByText('8 h')).toBeInTheDocument();
    expect(within(table).getByText('€400.00')).toBeInTheDocument();
    const units = screen.getByLabelText('Units of Anna');
    fireEvent.change(units, { target: { value: '50' } });
    fireEvent.blur(units);
    expect(session.doc.assignments[0]!.units).toBe(50);
    expect(session.undoLabel).toBe('Change units');
  });

  it('creates a new resource from a typed name and removes assignments', async () => {
    render(<TaskInfoDialog uid={1} open onOpenChange={vi.fn()} />);
    await user.click(screen.getByRole('tab', { name: 'Resources' }));
    fireEvent.change(screen.getByLabelText('Resource to assign'), { target: { value: '__new__' } });
    const name = screen.getByPlaceholderText('Name of the new resource');
    fireEvent.change(name, { target: { value: 'Bob' } });
    fireEvent.keyDown(name, { key: 'Enter' });
    expect(session.doc.resources.map((r) => r.name)).toEqual(['Anna', 'Steel', 'Bob']);
    expect(session.doc.assignments).toHaveLength(1);
    await user.click(screen.getByRole('button', { name: 'Remove Bob' }));
    expect(session.doc.assignments).toHaveLength(0);
    expect(session.undoLabel).toBe('Remove assignment');
  });
});
