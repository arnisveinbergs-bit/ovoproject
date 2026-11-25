import { describe, expect, it } from 'vitest';
import '@/lib/i18n';
import { openFileObject } from './files';
import { session } from './store';

const minimal = {
  formatVersion: 1,
  source: { format: 'ovoproj', path: null },
  tasks: [
    { uid: 0, id: 0, name: 'Plan', outlineLevel: 0, summary: true },
    { uid: 1, id: 1, name: 'Build', outlineLevel: 1, parentUid: 0, duration: { minutes: 960, unit: 'd' } },
  ],
};

describe('openFileObject', () => {
  it('opens a .ovoproj file without the bridge', async () => {
    const file = new File([JSON.stringify(minimal)], 'plan.ovoproj', { type: 'application/json' });
    await openFileObject(file);
    expect(session.doc.tasks).toHaveLength(2);
    expect(session.doc.tasks[1]!.name).toBe('Build');
    expect(session.doc.tasks[1]!.constraintType).toBe('asSoonAsPossible');
    expect(session.dirty).toBe(false);
  });

  it('rejects an unknown extension without touching the document', async () => {
    const before = session.doc;
    await openFileObject(new File(['x'], 'plan.docx'));
    expect(session.doc).toBe(before);
  });
});
