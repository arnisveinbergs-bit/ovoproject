import { buildDisplayRows, parseProjectDocument, TableSettingsSchema } from '@ovoproject/core';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import '@/lib/i18n';
import { setLocale } from '@/lib/i18n';
import { session, setUi } from '@/app/store';
import { TaskTable } from './TaskTable';

const doc = parseProjectDocument({
  project: { minutesPerDay: 480, minutesPerWeek: 2400, daysPerMonth: 20 },
  tasks: [
    { uid: 0, id: 0, name: 'Plan', outlineLevel: 0, summary: true },
    { uid: 1, id: 1, name: 'Design', outlineLevel: 1, parentUid: 0, summary: true, start: '2026-01-05T08:00:00', finish: '2026-01-16T17:00:00', duration: { minutes: 4800, unit: 'd' } },
    { uid: 2, id: 2, name: 'Sketch', outlineLevel: 2, parentUid: 1, start: '2026-01-05T08:00:00', finish: '2026-01-09T17:00:00', duration: { minutes: 2400, unit: 'd' }, percentComplete: 50 },
    { uid: 3, id: 3, name: 'Review', outlineLevel: 2, parentUid: 1, start: '2026-01-12T08:00:00', finish: '2026-01-16T17:00:00', duration: { minutes: 2400, unit: 'w' } },
  ],
  relations: [{ predecessorUid: 2, successorUid: 3, type: 'SS', lag: { minutes: 480, unit: 'd' } }],
  resources: [{ uid: 1, id: 1, name: 'Anna' }],
  assignments: [{ uid: 1, taskUid: 2, resourceUid: 1, units: 50 }],
});

describe('TaskTable', () => {
  it('renders rows with localized durations, dates, predecessors and resources', async () => {
    await setLocale('lv');
    session.replace(doc);
    setUi({ hasProject: true, selectedUid: 2, selectedUids: [2] });
    render(<TaskTable rows={buildDisplayRows(session.doc, TableSettingsSchema.parse({}))} view="gantt" scrollTop={0} onScrollTop={() => undefined} />);
    expect(screen.getByText('Design')).toBeInTheDocument();
    expect(screen.getByText('Sketch')).toBeInTheDocument();
    expect(screen.getAllByText('10 d').length).toBeGreaterThan(0);
    expect(screen.getByText('1 ned')).toBeInTheDocument();
    expect(screen.getAllByText('05.01.2026').length).toBe(2);
    expect(screen.getByText('2SS+1 d')).toBeInTheDocument();
    expect(screen.getByText('Anna[50%]')).toBeInTheDocument();
    expect(screen.getByText('Uzdevuma nosaukums')).toBeInTheDocument();
  });

  it('hides children of a collapsed summary', async () => {
    session.replace(parseProjectDocument({ ...doc, tasks: doc.tasks.map((t) => (t.uid === 1 ? { ...t, expanded: false } : t)) }));
    render(<TaskTable rows={buildDisplayRows(session.doc, TableSettingsSchema.parse({}))} view="gantt" scrollTop={0} onScrollTop={() => undefined} />);
    expect(screen.queryByText('Sketch')).not.toBeInTheDocument();
  });
});
