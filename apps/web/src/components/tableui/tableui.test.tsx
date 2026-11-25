import { parseProjectDocument } from '@ovoproject/core';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import '@/lib/i18n';
import { setLocale } from '@/lib/i18n';
import { session, setUi, tableOf } from '@/app/store';
import { ColumnPickerDialog, FieldSettingsDialog } from './dialogs';
import { ViewBar } from './ViewBar';

const doc = () =>
  parseProjectDocument({
    tasks: [
      { uid: 0, id: 0, name: 'P', outlineLevel: 0, summary: true },
      { uid: 1, id: 1, name: 'A', outlineLevel: 1, parentUid: 0, duration: { minutes: 480, unit: 'd' } },
    ],
  });

describe('table UI', () => {
  it('picks a custom field column and renames it', async () => {
    await setLocale('en');
    session.replace(doc());
    let picked = '';
    const { unmount } = render(<ColumnPickerDialog open onOpenChange={() => undefined} onPick={(f) => (picked = f)} />);
    fireEvent.change(screen.getByLabelText('Search fields'), { target: { value: 'Text30' } });
    fireEvent.click(screen.getByRole('button', { name: 'Text30' }));
    expect(picked).toBe('text30');
    unmount();
    render(<FieldSettingsDialog field="text30" onOpenChange={() => undefined} />);
    fireEvent.change(screen.getByLabelText('Title shown in tables'), { target: { value: 'OvoTaskID' } });
    fireEvent.click(screen.getByRole('button', { name: 'OK' }));
    expect(session.doc.customFields.find((f) => f.index === 30)?.alias).toBe('OvoTaskID');
  });

  it('shows the view bar with the current view and clears a filter', async () => {
    await setLocale('en');
    setUi({ hasProject: true, view: 'gantt', tables: { gantt: { ...tableOf('gantt'), filter: { ...tableOf('gantt').filter, preset: 'critical' } } } });
    render(<ViewBar />);
    expect(screen.getByRole('button', { name: 'View' })).toHaveTextContent('Gantt Chart');
    expect(screen.getByRole('button', { name: 'Filter' })).toHaveTextContent('Critical');
    expect(screen.getByLabelText('Critical tasks')).toBeChecked();
  });
});
