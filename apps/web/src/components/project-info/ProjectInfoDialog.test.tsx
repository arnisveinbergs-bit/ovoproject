import { parseProjectDocument } from '@ovoproject/core';
import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import '@/lib/i18n';
import { setLocale } from '@/lib/i18n';
import { session } from '@/app/store';
import { ProjectInfoDialog } from './ProjectInfoDialog';

const makeDoc = () =>
  parseProjectDocument({
    project: { title: 'Launch', minutesPerDay: 480, minutesPerWeek: 2400, daysPerMonth: 20, startDate: '2026-01-05T08:00:00', defaultCalendarUid: 1 },
    tasks: [
      { uid: 0, id: 0, name: 'Plan', outlineLevel: 0, summary: true },
      { uid: 1, id: 1, name: 'Design', outlineLevel: 1, parentUid: 0, start: '2026-01-05T08:00:00', finish: '2026-01-09T17:00:00', duration: { minutes: 2400, unit: 'd' } },
      { uid: 2, id: 2, name: 'Go live', outlineLevel: 1, parentUid: 0, milestone: true, duration: { minutes: 0, unit: 'd' } },
    ],
    calendars: [{ uid: 1, name: 'Standard', days: Array.from({ length: 7 }, (_, i) => ({ type: i < 5 ? 'working' : 'nonWorking', hours: i < 5 ? [{ from: '08:00', to: '17:00' }] : [] })) }],
  });

describe('ProjectInfoDialog', () => {
  beforeEach(async () => {
    await setLocale('en');
    session.replace(makeDoc());
  });

  it('shows the project and commits hours per day as minutes', () => {
    render(<ProjectInfoDialog open onOpenChange={vi.fn()} />);
    expect(screen.getByRole('dialog', { name: 'Project information' })).toBeInTheDocument();
    expect(screen.getByLabelText('Title')).toHaveValue('Launch');
    expect(screen.getByLabelText('Project start')).toHaveValue('2026-01-05T08:00');
    expect(screen.getByText('Milestones').nextElementSibling).toHaveTextContent('1');
    const hours = screen.getByLabelText('Hours per day');
    expect(hours).toHaveValue(8);
    fireEvent.change(hours, { target: { value: '7' } });
    fireEvent.blur(hours);
    expect(session.doc.project.minutesPerDay).toBe(420);
    expect(session.undoLabel).toBe('Change project information');
  });

  it('validates the currency code and changes the schedule direction', () => {
    render(<ProjectInfoDialog open onOpenChange={vi.fn()} />);
    const code = screen.getByLabelText('Currency code');
    fireEvent.change(code, { target: { value: 'EU' } });
    fireEvent.blur(code);
    expect(screen.getByRole('alert')).toHaveTextContent('Enter a three-letter currency code such as EUR.');
    fireEvent.change(code, { target: { value: 'usd' } });
    fireEvent.blur(code);
    expect(session.doc.project.currencyCode).toBe('USD');
    fireEvent.change(screen.getByLabelText('Schedule from'), { target: { value: 'finish' } });
    expect(session.doc.project.scheduleFrom).toBe('finish');
  });
});
