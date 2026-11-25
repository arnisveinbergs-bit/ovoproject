import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseProjectDocument } from '../model/document.js';
import { computeSchedule } from '../scheduler/schedule.js';
import { localToMs, msToLocal } from '../time/instant.js';

/**
 * Reference test: the schedule computed by our engine is compared with the dates Microsoft
 * Project saved in the sample plan. Only automatically scheduled, active tasks count.
 */
const sample = parseProjectDocument(JSON.parse(readFileSync(new URL('../../../../samples/ProjectGrindu2026_10_ver1.ovoproj', import.meta.url), 'utf8')));

const TOLERANCE_MS = 60_000;

describe('reference: ProjectGrindu2026_10_ver1', () => {
  it('reproduces the stored start and finish dates of the sample plan', () => {
    const t0 = performance.now();
    const result = computeSchedule(sample);
    const elapsed = performance.now() - t0;
    const rows = { leaf: { total: 0, ok: 0 }, summary: { total: 0, ok: 0 } };
    const mismatches: string[] = [];
    for (const t of sample.tasks) {
      if (t.blank || !t.active || t.outlineLevel === 0 || t.mode !== 'auto' || !t.start || !t.finish) continue;
      const r = result.byUid.get(t.uid)!;
      const bucket = t.summary ? rows.summary : rows.leaf;
      bucket.total++;
      const ds = Math.abs(r.start - localToMs(t.start));
      const df = Math.abs(r.finish - localToMs(t.finish));
      if (ds <= TOLERANCE_MS && df <= TOLERANCE_MS) bucket.ok++;
      else
        mismatches.push(
          `#${t.id} ${t.summary ? '[S] ' : ''}${t.name.slice(0, 40)} | stored ${t.start}..${t.finish} | ours ${msToLocal(r.start)}..${msToLocal(r.finish)} | ${t.constraintType}${t.constraintDate ? '@' + t.constraintDate : ''} dur=${t.duration?.minutes}${t.duration?.unit}`,
        );
    }
    const pct = (b: { total: number; ok: number }) => (b.total ? Math.round((1000 * b.ok) / b.total) / 10 : 100);
    // eslint-disable-next-line no-console
    console.log(`reference: leaves ${rows.leaf.ok}/${rows.leaf.total} (${pct(rows.leaf)}%), summaries ${rows.summary.ok}/${rows.summary.total} (${pct(rows.summary)}%), ${elapsed.toFixed(1)} ms, cyclic=${result.cyclic.size}`);
    // eslint-disable-next-line no-console
    console.log(mismatches.slice(0, 25).join('\n'));
    expect(pct(rows.leaf)).toBeGreaterThanOrEqual(95);
    expect(pct(rows.summary)).toBeGreaterThanOrEqual(90);
  });

  it('reproduces the stored work of assignments and tasks', () => {
    const result = computeSchedule(sample);
    let total = 0;
    let ok = 0;
    const bad: string[] = [];
    for (const a of sample.assignments) {
      const r = result.assignments.get(a.uid);
      if (!r || !a.work) continue;
      total++;
      if (Math.abs(r.workMs / 60000 - a.work.minutes) <= 1) ok++;
      else if (bad.length < 10) bad.push(`assignment task ${a.taskUid}: stored ${a.work.minutes} min, ours ${(r.workMs / 60000).toFixed(1)} min`);
    }
    let tTotal = 0;
    let tOk = 0;
    for (const t of sample.tasks) {
      if (t.blank || t.summary || !t.work || t.work.minutes === 0) continue;
      tTotal++;
      const r = result.byUid.get(t.uid)!;
      if (Math.abs(r.workMs / 60000 - t.work.minutes) <= 1) tOk++;
    }
    // eslint-disable-next-line no-console
    console.log(`reference work: assignments ${ok}/${total}, tasks ${tOk}/${tTotal}\n${bad.join('\n')}`);
    expect(ok / Math.max(1, total)).toBeGreaterThanOrEqual(0.95);
  });
});
