import { localToMs, parseProjectDocument, scheduleInPlace, type ProjectDocument } from '@ovoproject/core';
import { fireEvent, render, screen } from '@testing-library/react';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import '@/lib/i18n';
import { setLocale } from '@/lib/i18n';
import { ZOOM_LEVELS, unitStart } from '../../gantt/timescale';
import { ResourceUsageView } from './ResourceUsageView';
import { TaskUsageView } from './TaskUsageView';

const D = 480;
const standard = {
  uid: 1,
  name: 'Standard',
  days: [
    ...Array.from({ length: 5 }, () => ({ type: 'working', hours: [{ from: '08:00', to: '12:00' }, { from: '13:00', to: '17:00' }] })),
    { type: 'nonWorking', hours: [] },
    { type: 'nonWorking', hours: [] },
  ],
};

const outlineDoc = (): ProjectDocument => {
  const d = parseProjectDocument({
    project: { startDate: '2026-01-05T08:00:00', defaultCalendarUid: 1, currencyCode: 'EUR' },
    calendars: [standard],
    tasks: [
      { uid: 0, id: 0, name: 'P', outlineLevel: 0, summary: true },
      { uid: 1, id: 1, name: 'Phase', outlineLevel: 1, parentUid: 0, summary: true },
      { uid: 2, id: 2, name: 'Design', outlineLevel: 2, parentUid: 1, duration: { minutes: 3 * D, unit: 'd' } },
      { uid: 3, id: 3, name: 'Build', outlineLevel: 2, parentUid: 1, duration: { minutes: 5 * D, unit: 'd' } },
    ],
    relations: [{ predecessorUid: 2, successorUid: 3 }],
    resources: [{ uid: 1, id: 1, name: 'Anna', type: 'work' }],
    assignments: [{ uid: 1, taskUid: 3, resourceUid: 1, units: 50 }],
  });
  scheduleInPlace(d);
  return d;
};

const overDoc = (): ProjectDocument => {
  const d = parseProjectDocument({
    project: { startDate: '2026-01-05T08:00:00', defaultCalendarUid: 1, currencyCode: 'EUR' },
    calendars: [standard],
    tasks: [
      { uid: 0, id: 0, name: 'P', outlineLevel: 0, summary: true },
      { uid: 1, id: 1, name: 'A', outlineLevel: 1, parentUid: 0, duration: { minutes: D, unit: 'd' } },
      { uid: 2, id: 2, name: 'B', outlineLevel: 1, parentUid: 0, duration: { minutes: D, unit: 'd' } },
    ],
    resources: [{ uid: 1, id: 1, name: 'Anna', type: 'work', maxUnits: 100 }],
    assignments: [
      { uid: 1, taskUid: 1, resourceUid: 1, units: 100 },
      { uid: 2, taskUid: 2, resourceUid: 1, units: 100 },
    ],
  });
  scheduleInPlace(d);
  return d;
};

const START = localToMs('2026-01-05T08:00:00');
const WEEK = 7 * 86_400_000;
const common = {
  scrollTop: 0,
  onScrollTop: () => undefined,
  tableWidth: 400,
  onTableWidth: () => undefined,
  localeTag: 'en-GB',
  weekStartsOn: 1 as const,
  version: 1,
};

beforeAll(async () => {
  await setLocale('en');
});

describe('TaskUsageView', () => {
  it('renders a task row, its assignment row and the work of the assignment per week', () => {
    const doc = outlineDoc();
    const zoom = ZOOM_LEVELS.find((z) => z.id === 'months-weeks')!;
    const originMs = unitStart(START, 'week', 1);
    const onSelectTask = vi.fn();
    render(<TaskUsageView {...common} doc={doc} zoom={zoom} originMs={originMs} endMs={originMs + 5 * WEEK} selectedUid={3} onSelectTask={onSelectTask} onOpenTask={() => undefined} />);
    expect(screen.getByText('Phase')).toBeInTheDocument();
    expect(screen.getByText('Build')).toBeInTheDocument();
    // Assignment row labelled with the resource name and its units.
    expect(screen.getByText('Anna')).toBeInTheDocument();
    expect(screen.getByText('50%')).toBeInTheDocument();
    // Anna works 4 h/day on Build (Thu 8 – Wed 14 Jan): 8 h in the first week, 12 h in the second,
    // shown on the assignment row, the task row and the summary row.
    expect(screen.getAllByText('8 h').length).toBeGreaterThanOrEqual(3);
    expect(screen.getAllByText('12 h').length).toBeGreaterThanOrEqual(3);
    // Totals column: 20 h on Build and on the assignment.
    expect(screen.getAllByText('20 h').length).toBeGreaterThanOrEqual(2);
    // Collapsing the task hides the assignment row.
    fireEvent.click(screen.getAllByLabelText('Collapse')[0]!);
    expect(screen.queryByText('Anna')).not.toBeInTheDocument();
    // Selecting the assignment row reports its task.
    fireEvent.click(screen.getAllByLabelText('Expand')[0]!);
    fireEvent.mouseDown(screen.getByText('Anna'));
    expect(onSelectTask).toHaveBeenCalledWith(3);
  });
});

describe('ResourceUsageView', () => {
  it('marks a day where the resource works more than its capacity', () => {
    const doc = overDoc();
    const zoom = ZOOM_LEVELS.find((z) => z.id === 'weeks-days')!;
    const originMs = unitStart(START, 'week', 1);
    const { container } = render(
      <ResourceUsageView {...common} doc={doc} zoom={zoom} originMs={originMs} endMs={originMs + 2 * WEEK} selectedResourceUid={1} onSelectResource={() => undefined} onSelectTask={() => undefined} onOpenTask={() => undefined} />,
    );
    expect(screen.getByText('Anna')).toBeInTheDocument();
    expect(screen.getByText('A')).toBeInTheDocument();
    expect(screen.getByText('B')).toBeInTheDocument();
    const over = container.querySelectorAll('[data-over="true"]');
    expect(over.length).toBe(1);
    expect(over[0]!.textContent).toBe('16 h');
    // Assignment rows are never marked.
    expect(screen.getAllByText('8 h').length).toBeGreaterThanOrEqual(2);
  });
});
