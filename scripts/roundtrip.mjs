#!/usr/bin/env node
/**
 * Round-trip check through the file bridge: <file> -> JSON -> Project XML -> JSON, then a
 * field-by-field comparison of tasks, relations, resources, assignments and calendars.
 * Usage: node scripts/roundtrip.mjs samples/ProjectGrindu2026_10_ver1.mpp [workdir]
 * Exit code 1 when differences are found. Needs the bridge jar (pnpm build:bridge).
 */
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const file = process.argv[2];
if (!file) {
  console.error('usage: roundtrip.mjs <project file> [workdir]');
  process.exit(2);
}
const work = process.argv[3] ?? mkdtempSync(join(tmpdir(), 'ovoproject-roundtrip-'));
const run = (...args) => {
  const r = spawnSync(process.execPath, [resolve('scripts/filebridge.mjs'), ...args], { stdio: ['ignore', 'pipe', 'inherit'] });
  if (r.status !== 0) {
    console.error(`filebridge ${args[0]} failed`);
    process.exit(1);
  }
  return r.stdout.toString();
};
const a = join(work, 'a.json');
const xml = join(work, 'a.xml');
const b = join(work, 'b.json');
run('read', resolve(file), a);
run('write', 'mspdi', xml, a);
run('read', xml, b);
const A = JSON.parse(readFileSync(a, 'utf8'));
const B = JSON.parse(readFileSync(b, 'utf8'));

const diffs = [];
const note = (s) => diffs.length < 60 && diffs.push(s);
const near = (x, y) => (typeof x === 'number' && typeof y === 'number' ? Math.abs(x - y) < 0.01 : JSON.stringify(x) === JSON.stringify(y));
const cmp = (label, x, y, fields) => {
  for (const f of fields) if (!near(x[f], y[f])) note(`${label}.${f}: ${JSON.stringify(x[f])} -> ${JSON.stringify(y[f])}`);
};

const byUid = (list) => new Map(list.map((x) => [x.uid, x]));
if (A.tasks.length !== B.tasks.length) note(`tasks: ${A.tasks.length} -> ${B.tasks.length}`);
const bt = byUid(B.tasks);
const TASK_FIELDS = ['name', 'outlineLevel', 'parentUid', 'summary', 'milestone', 'active', 'mode', 'type', 'start', 'finish', 'constraintType', 'constraintDate', 'deadline', 'percentComplete', 'priority', 'notes', 'wbs', 'estimated', 'actualStart', 'actualFinish', 'calendarUid'];
for (const t of A.tasks) {
  const u = bt.get(t.uid);
  if (!u) {
    note(`task ${t.uid} missing`);
    continue;
  }
  cmp(`task#${t.id}`, t, u, TASK_FIELDS);
  if (!near(t.duration?.minutes ?? null, u.duration?.minutes ?? null)) note(`task#${t.id}.duration ${t.duration?.minutes} -> ${u.duration?.minutes}`);
  const b0 = t.baselines?.['0'];
  const c0 = u.baselines?.['0'];
  if (JSON.stringify(b0?.start ?? null) !== JSON.stringify(c0?.start ?? null) || JSON.stringify(b0?.finish ?? null) !== JSON.stringify(c0?.finish ?? null)) note(`task#${t.id}.baseline0 ${b0?.start}..${b0?.finish} -> ${c0?.start}..${c0?.finish}`);
  if (JSON.stringify(t.custom) !== JSON.stringify(u.custom)) note(`task#${t.id}.custom differs`);
}
const relKey = (r) => `${r.predecessorUid}>${r.successorUid}`;
const br = new Map(B.relations.map((r) => [relKey(r), r]));
if (A.relations.length !== B.relations.length) note(`relations: ${A.relations.length} -> ${B.relations.length}`);
for (const r of A.relations) {
  const u = br.get(relKey(r));
  if (!u) note(`relation ${relKey(r)} missing`);
  else if (r.type !== u.type || !near(r.lag.minutes, u.lag.minutes)) note(`relation ${relKey(r)}: ${r.type} ${r.lag.minutes} -> ${u.type} ${u.lag.minutes}`);
}
if (A.resources.length !== B.resources.length) note(`resources: ${A.resources.length} -> ${B.resources.length}`);
const bres = byUid(B.resources);
for (const r of A.resources) {
  const u = bres.get(r.uid);
  if (!u) note(`resource ${r.uid} missing`);
  else cmp(`resource#${r.id}`, r, u, ['name', 'type', 'email', 'initials', 'maxUnits', 'calendarUid']);
}
if (A.assignments.length !== B.assignments.length) note(`assignments: ${A.assignments.length} -> ${B.assignments.length}`);
const asgKey = (x) => `${x.taskUid}/${x.resourceUid}`;
const basg = new Map(B.assignments.map((x) => [asgKey(x), x]));
for (const x of A.assignments) {
  const u = basg.get(asgKey(x));
  if (!u) note(`assignment ${asgKey(x)} missing`);
  else if (!near(x.units, u.units) || !near(x.work?.minutes ?? null, u.work?.minutes ?? null)) note(`assignment ${asgKey(x)}: units ${x.units}->${u.units}, work ${x.work?.minutes}->${u.work?.minutes}`);
}
if (A.calendars.length !== B.calendars.length) note(`calendars: ${A.calendars.length} -> ${B.calendars.length}`);
const bcal = byUid(B.calendars);
for (const c of A.calendars) {
  const u = bcal.get(c.uid);
  if (!u) note(`calendar ${c.uid} missing`);
  else {
    cmp(`calendar ${c.name}`, c, u, ['name', 'baseUid']);
    if (JSON.stringify(c.days) !== JSON.stringify(u.days)) note(`calendar ${c.name}.days differ`);
    if (JSON.stringify(c.exceptions) !== JSON.stringify(u.exceptions)) note(`calendar ${c.name}.exceptions differ`);
  }
}
cmp('project', A.project, B.project, ['startDate', 'finishDate', 'statusDate', 'currencyCode', 'currencySymbol', 'minutesPerDay', 'minutesPerWeek', 'daysPerMonth', 'defaultCalendarUid', 'weekStartDay', 'scheduleFrom', 'defaultTaskType']);

console.log(`round trip ${file}: ${A.tasks.length} tasks, ${A.relations.length} relations, ${A.resources.length} resources, ${A.assignments.length} assignments, ${A.calendars.length} calendars; XML at ${xml}`);
if (diffs.length) {
  console.log(`${diffs.length}${diffs.length >= 60 ? '+' : ''} differences:`);
  for (const d of diffs) console.log('  ' + d);
  process.exit(1);
}
console.log('no differences');
