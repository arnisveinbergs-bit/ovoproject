import {
  DocumentSession,
  emptyProjectDocument,
  insertTask,
  setProjectStart,
} from '@ovoproject/core';
import { describe, expect, it } from 'vitest';
import { tasksToOvoTaskCsv } from '../csv.js';
import { importCsvRows, parseOvoTaskCsv } from '../csv-import.js';

describe('OvoTask CSV', () => {
  it('exports and re-imports hierarchy, dates and links', () => {
    const s = new DocumentSession(emptyProjectDocument());
    s.update('setup', (d) => {
      setProjectStart('2026-03-02T08:00:00')(d);
      const p = insertTask(null, { name: 'Phase' })(d);
      const a = insertTask(null, { name: 'A, with comma' })(d);
      const b = insertTask(null, { name: 'B' })(d);
      for (const uid of [a, b]) {
        const t = d.tasks.find((x) => x.uid === uid)!;
        t.parentUid = p;
        t.outlineLevel = 2;
      }
      d.relations.push({
        predecessorUid: a,
        successorUid: b,
        type: 'FS',
        lag: { minutes: 0, unit: 'd' },
      });
    });
    const csv = tasksToOvoTaskCsv(s.doc, null);
    expect(csv.split('\n')[0]).toContain('external_id,title');
    expect(csv).toContain('"A, with comma"');
    const rows = parseOvoTaskCsv(csv)!;
    expect(rows).toHaveLength(3);
    expect(rows[1]!.parentExternalId).toBe(rows[0]!.externalId);
    expect(rows[2]!.blockedBy).toEqual([rows[1]!.externalId]);

    const target = new DocumentSession(emptyProjectDocument());
    target.update('import', (d) => {
      setProjectStart('2026-03-02T08:00:00')(d);
      importCsvRows(d, rows, null);
    });
    const names = target.doc.tasks
      .filter((t) => t.outlineLevel > 0)
      .map((t) => `${t.outlineLevel}:${t.name}`);
    expect(names).toEqual(['1:Phase', '2:A, with comma', '2:B']);
    const a = target.doc.tasks.find((t) => t.name === 'A, with comma')!;
    const b = target.doc.tasks.find((t) => t.name === 'B')!;
    expect(a.start).toBe('2026-03-02T08:00:00');
    expect(target.doc.relations).toEqual([
      expect.objectContaining({ predecessorUid: a.uid, successorUid: b.uid }),
    ]);
    expect(b.start! > a.finish!).toBe(true);
  });

  it('rejects a file without a title column', () => {
    expect(parseOvoTaskCsv('a,b\n1,2')).toBeNull();
  });
});
