import {
  addRelation,
  addResource,
  assignResource,
  makeTask,
  nextUid,
  renumber,
  reschedule,
  setCustomFieldValue,
  setPercentComplete,
  setTaskNotes,
  subtreeEnd,
  WorkingCalendar,
  localToMs,
  type ProjectDocument,
} from '@ovoproject/core';
import { parseCsv, type OVOTASK_CSV_HEADERS } from './csv.js';
import { LINK_FIELD_KEY } from './mapping.js';

export interface CsvRow {
  externalId: string;
  title: string;
  description: string;
  startAt: string;
  dueAt: string;
  assigneeEmail: string;
  parentExternalId: string;
  blockedBy: string[];
  completed: boolean;
  kind: string;
}

/** Parse a CSV in the OvoTask import/export format. Returns null when there is no title column. */
export const parseOvoTaskCsv = (text: string): CsvRow[] | null => {
  const rows = parseCsv(text);
  if (!rows.length) return null;
  const header = rows[0]!.map((h) => h.trim().toLowerCase());
  const col = (name: (typeof OVOTASK_CSV_HEADERS)[number] | 'id' | 'name') => header.indexOf(name);
  const title = col('title') >= 0 ? col('title') : col('name');
  if (title < 0) return null;
  const get = (r: string[], i: number) => (i >= 0 ? (r[i] ?? '').trim() : '');
  const out: CsvRow[] = [];
  rows.slice(1).forEach((r, i) => {
    if (!r.some((c) => c.trim())) return;
    const ext = get(r, col('external_id')) || get(r, col('id')) || `row:${i + 2}`;
    out.push({
      externalId: ext,
      title: get(r, title),
      description: get(r, col('description')),
      startAt: get(r, col('start_at')),
      dueAt: get(r, col('due_at')),
      assigneeEmail: get(r, col('assignee_email')),
      parentExternalId: get(r, col('parent_external_id')),
      blockedBy: get(r, col('blocked_by'))
        .split(/[;|]/)
        .map((s) => s.trim())
        .filter(Boolean),
      completed: /^(true|1|yes|x)$/i.test(get(r, col('completed'))),
      kind: get(r, col('kind')).toLowerCase(),
    });
  });
  return out;
};

const toLocal = (v: string, time: string): string | null => {
  if (!v) return null;
  const m = v.match(/^(\d{4}-\d{2}-\d{2})/);
  if (m) return `${m[1]}T${time}:00`;
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return null;
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${time}:00`;
};

/**
 * Add CSV rows as tasks under `underUid` (null = top level). Rows whose external id is an
 * OvoTask task id (not `ovoproject:` or `row:`) are linked through Text30. Returns the uids.
 */
export const importCsvRows = (
  doc: ProjectDocument,
  rows: readonly CsvRow[],
  underUid: number | null,
): number[] => {
  const uidByExt = new Map<string, number>();
  for (const t of doc.tasks) {
    if (t.guid) uidByExt.set(t.guid, t.uid);
    const linked = t.custom.text['30'];
    if (linked) uidByExt.set(linked, t.uid);
  }
  const byExt = new Map(rows.map((r) => [r.externalId, r]));
  const depth = (r: CsvRow, seen = new Set<string>()): number => {
    const p = byExt.get(r.parentExternalId);
    if (!p || seen.has(r.externalId)) return 0;
    seen.add(r.externalId);
    return 1 + depth(p, seen);
  };
  const ordered = rows
    .map((r, i) => ({ r, i, d: depth(r) }))
    .sort((a, b) => a.d - b.d || a.i - b.i);
  const created: number[] = [];
  const cals = WorkingCalendar.buildAll(doc);
  const cal =
    (doc.project.defaultCalendarUid !== null
      ? cals.get(doc.project.defaultCalendarUid)
      : undefined) ?? WorkingCalendar.standard();
  for (const { r } of ordered) {
    const parentUid =
      (r.parentExternalId ? uidByExt.get(r.parentExternalId) : undefined) ?? underUid ?? null;
    const uid = nextUid(doc);
    if (parentUid === null) {
      const root = doc.tasks.find((t) => t.outlineLevel === 0);
      let pos = doc.tasks.length;
      while (pos > 1 && doc.tasks[pos - 1]!.blank) pos--;
      doc.tasks.splice(pos, 0, makeTask(doc, uid, root ? root.uid : null, 1, { name: r.title }));
    } else {
      const i = doc.tasks.findIndex((t) => t.uid === parentUid);
      const parent = doc.tasks[i]!;
      doc.tasks.splice(
        subtreeEnd(doc, i) + 1,
        0,
        makeTask(doc, uid, parent.uid, parent.outlineLevel + 1, { name: r.title }),
      );
    }
    const t = doc.tasks.find((x) => x.uid === uid)!;
    const start = toLocal(r.startAt, '08:00');
    const finish = toLocal(r.dueAt, '17:00');
    if (r.kind === 'milestone') {
      t.duration = { minutes: 0, unit: 'd' };
      t.milestone = true;
      const at = finish ?? start;
      if (at) {
        t.constraintType = 'startNoEarlierThan';
        t.constraintDate = `${at.slice(0, 10)}T08:00:00`;
      }
    } else if (start && finish) {
      t.duration = {
        minutes: Math.max(
          0,
          Math.round(cal.workingMsBetween(localToMs(start), localToMs(finish)) / 60_000),
        ),
        unit: 'd',
      };
      t.constraintType = 'startNoEarlierThan';
      t.constraintDate = start;
    } else if (start) {
      t.constraintType = 'startNoEarlierThan';
      t.constraintDate = start;
    } else if (finish) {
      t.constraintType = 'finishNoEarlierThan';
      t.constraintDate = finish;
    }
    if (r.description) setTaskNotes(uid, r.description)(doc);
    if (/^ovoproject:/.test(r.externalId)) t.guid = null;
    else if (/^row:/.test(r.externalId)) t.guid = null;
    else if (
      /^[0-9a-f-]{32,36}$/i.test(r.externalId) &&
      r.externalId.includes('-') &&
      r.externalId.length === 36 &&
      /^[0-9A-F-]+$/.test(r.externalId)
    )
      t.guid = r.externalId;
    else setCustomFieldValue(uid, LINK_FIELD_KEY, r.externalId)(doc);
    uidByExt.set(r.externalId, uid);
    created.push(uid);
  }
  renumber(doc);
  for (const { r } of ordered) {
    const uid = uidByExt.get(r.externalId)!;
    const t = doc.tasks.find((x) => x.uid === uid)!;
    if (r.assigneeEmail && !t.summary) {
      const res = doc.resources.find(
        (x) => x.email?.toLowerCase() === r.assigneeEmail.toLowerCase(),
      );
      const ruid = res
        ? res.uid
        : addResource({ name: r.assigneeEmail.split('@')[0]!, email: r.assigneeEmail })(doc);
      void res;
      assignResource(uid, ruid)(doc);
    }
    for (const b of r.blockedBy) {
      const pred = uidByExt.get(b);
      if (
        pred !== undefined &&
        pred !== uid &&
        !doc.relations.some((x) => x.predecessorUid === pred && x.successorUid === uid)
      )
        addRelation(pred, uid, 'FS', { minutes: 0, unit: 'd' })(doc);
    }
  }
  reschedule(doc);
  for (const { r } of ordered) {
    const uid = uidByExt.get(r.externalId)!;
    const t = doc.tasks.find((x) => x.uid === uid)!;
    if (r.completed && !t.summary) setPercentComplete(uid, 100)(doc);
  }
  return created;
};
