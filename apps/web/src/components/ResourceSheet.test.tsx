import { parseProjectDocument } from '@ovoproject/core';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import '@/lib/i18n';
import { setLocale } from '@/lib/i18n';
import { session, setUi } from '@/app/store';
import { ResourceSheet, insertResource } from './ResourceSheet';

describe('ResourceSheet', () => {
  it('lists resources with rates, work and cost and edits the rate', async () => {
    await setLocale('en');
    session.replace(
      parseProjectDocument({
        project: { currencyCode: 'EUR', currencySymbol: '€', defaultCalendarUid: 1 },
        calendars: [{ uid: 1, name: 'Standard', days: [...Array.from({ length: 5 }, () => ({ type: 'working', hours: [{ from: '08:00', to: '17:00' }] })), { type: 'nonWorking', hours: [] }, { type: 'nonWorking', hours: [] }] }],
        tasks: [{ uid: 0, id: 0, name: 'P', outlineLevel: 0, summary: true }],
        resources: [
          { uid: 1, id: 1, name: 'Anna', type: 'work', costRateTables: [[{ standardRate: 50, standardRateUnit: 'h' }]], work: { minutes: 480, unit: 'h' }, cost: 400, overallocated: true },
          { uid: 2, id: 2, name: 'Steel', type: 'material', materialLabel: 'kg' },
        ],
      }),
    );
    setUi({ hasProject: true, view: 'resourceSheet', selectedResourceUid: 1 });
    render(<ResourceSheet />);
    expect(screen.getByText('Anna')).toBeInTheDocument();
    expect(screen.getByText('Material')).toBeInTheDocument();
    expect(screen.getByText('8 h')).toBeInTheDocument();
    expect(screen.getByText(/€50(\.00)?\/h/)).toBeInTheDocument();
    expect(screen.getByLabelText('Overallocated')).toBeInTheDocument();
    const rateCell = screen.getByText(/€50(\.00)?\/h/);
    fireEvent.doubleClick(rateCell);
    const input = screen.getByDisplayValue('50/h');
    fireEvent.change(input, { target: { value: '60/d' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(session.doc.resources[0]!.costRateTables[0]![0]).toMatchObject({ standardRate: 60, standardRateUnit: 'd' });
  });

  it('inserts a resource with its own calendar', () => {
    const before = session.doc.resources.length;
    insertResource();
    expect(session.doc.resources).toHaveLength(before + 1);
    const r = session.doc.resources.at(-1)!;
    expect(session.doc.calendars.some((c) => c.resourceUid === r.uid)).toBe(true);
  });
});
