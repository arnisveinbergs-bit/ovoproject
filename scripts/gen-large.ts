/**
 * Generate a synthetic plan for performance testing.
 * Usage: pnpm exec tsx scripts/gen-large.ts [tasks=5000] [out=samples/large-5000.ovoproj]
 */
import { writeFileSync } from 'node:fs';
import { normalizeAndSchedule, parseProjectDocument, type ProjectDocumentInput } from '../packages/core/src/index.ts';

const count = Number(process.argv[2] ?? 5000);
const out = process.argv[3] ?? `samples/large-${count}.ovoproj`;
const D = 480;
let seed = 42;
const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;

const tasks: NonNullable<ProjectDocumentInput['tasks']> = [{ uid: 0, id: 0, name: 'Large plan', outlineLevel: 0, summary: true }];
const relations: NonNullable<ProjectDocumentInput['relations']> = [];
let uid = 1;
const phases = Math.max(1, Math.round(count / 250));
for (let p = 0; p < phases && uid < count; p++) {
  const phaseUid = uid++;
  tasks.push({ uid: phaseUid, id: phaseUid, name: `Phase ${p + 1}`, outlineLevel: 1, parentUid: 0, summary: true });
  const groups = 10;
  for (let g = 0; g < groups && uid < count; g++) {
    const groupUid = uid++;
    tasks.push({ uid: groupUid, id: groupUid, name: `Work package ${p + 1}.${g + 1}`, outlineLevel: 2, parentUid: phaseUid, summary: true });
    let prev: number | null = null;
    for (let k = 0; k < 24 && uid < count; k++) {
      const tUid = uid++;
      const days = 1 + Math.floor(rnd() * 15);
      tasks.push({ uid: tUid, id: tUid, name: `Task ${p + 1}.${g + 1}.${k + 1}`, outlineLevel: 3, parentUid: groupUid, duration: { minutes: days * D, unit: 'd' }, percentComplete: rnd() < 0.2 ? 100 : 0 });
      if (prev !== null && rnd() < 0.8) relations.push({ predecessorUid: prev, successorUid: tUid, type: rnd() < 0.8 ? 'FS' : 'SS', lag: { minutes: rnd() < 0.2 ? D : 0, unit: 'd' } });
      if (k === 23 && rnd() < 0.5) tasks[tasks.length - 1]!.milestone = true;
      prev = tUid;
    }
    if (g > 0) relations.push({ predecessorUid: groupUid - 25 > 0 ? groupUid - 1 : groupUid, successorUid: groupUid, type: 'FS', lag: { minutes: 0, unit: 'd' } });
  }
}
const doc = parseProjectDocument({
  project: { startDate: '2026-01-05T08:00:00', defaultCalendarUid: 1, title: `Large plan (${count})` },
  calendars: [
    {
      uid: 1,
      name: 'Standard',
      days: [
        ...Array.from({ length: 5 }, () => ({ type: 'working', hours: [{ from: '08:00', to: '12:00' }, { from: '13:00', to: '17:00' }] })),
        { type: 'nonWorking', hours: [] },
        { type: 'nonWorking', hours: [] },
      ],
    },
  ],
  tasks,
  relations,
});
const t0 = performance.now();
normalizeAndSchedule(doc);
console.log(`${doc.tasks.length} tasks, ${doc.relations.length} relations scheduled in ${(performance.now() - t0).toFixed(0)} ms`);
writeFileSync(out, JSON.stringify(doc));
console.log(`wrote ${out}`);
