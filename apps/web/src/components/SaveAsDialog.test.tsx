import { parseProjectDocument } from '@ovoproject/core';
import { render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import '@/lib/i18n';
import { setLocale } from '@/lib/i18n';
import { session } from '@/app/store';
import { SaveAsDialog } from './SaveAsDialog';

describe('SaveAsDialog', () => {
  it('lists the three formats and explains why the bridge formats are unavailable', async () => {
    await setLocale('en');
    session.replace(parseProjectDocument({ tasks: [{ uid: 0, id: 0, name: 'P', outlineLevel: 0, summary: true }] }));
    render(<SaveAsDialog open onOpenChange={() => undefined} />);
    expect(screen.getByText('Save as')).toBeInTheDocument();
    expect(screen.getByText('OvoProject file (.ovoproj)')).toBeInTheDocument();
    expect(screen.getByText('Project XML (.xml)')).toBeInTheDocument();
    expect(screen.getByText('Microsoft Project (.mpp)')).toBeInTheDocument();
    // No bridge in jsdom: both bridge formats report the reason.
    await waitFor(() => expect(screen.getAllByText('the file bridge is not running').length).toBe(2));
    expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled();
  });
});
