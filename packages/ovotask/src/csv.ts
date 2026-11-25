import type { ProjectDocument, Task } from '@ovoproject/core';

/**
 * CSV in the format of OvoTask's import wizard (headers are recognised by its synonym lists):
 * title, description, start_at, due_at, assignee_email, parent_external_id, external_id,
 * blocked_by, completed, kind, section. RFC 4180, UTF-8 BOM, CRLF.
 */

const q = (v: string | number | null | undefined): string => {
  if (v === null || v === undefined) return '';
  const s = String(v);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export const OVOTASK_CSV_HEADERS = [
  'external_id',
  'title',
  'description',
  'start_at',
  'due_at',
  'assignee_email',
  'parent_external_id',
  'blocked_by',
  'completed',
  'kind',
  'section',
] as const;

/** Stable external id of a task for OvoTask: its GUID, or `ovoproject:<uid>` when it has none. */
export const externalIdOf = (t: Task): string => t.guid ?? `ovoproject:${t.uid}`;

const dateOnly = (v: string | null) => (v ? v.slice(0, 10) : '');

export const tasksToOvoTaskCsv = (
  doc: ProjectDocument,
  uids: readonly number[] | null = null,
): string => {
  const set = uids ? new Set(uids) : null;
  const byUid = new Map(doc.tasks.map((t) => [t.uid, t]));
  const resources = new Map(doc.resources.map((r) => [r.uid, r]));
  const rows: string[] = [OVOTASK_CSV_HEADERS.join(',')];
  const level1 = (t: Task): Task | null => {
    let cur: Task | undefined = t;
    while (cur && cur.outlineLevel > 1)
      cur = cur.parentUid !== null ? byUid.get(cur.parentUid) : undefined;
    return cur && cur.outlineLevel === 1 ? cur : null;
  };
  for (const t of doc.tasks) {
    if (t.blank || t.outlineLevel === 0) continue;
    if (set && !set.has(t.uid)) continue;
    const parent = t.parentUid !== null ? byUid.get(t.parentUid) : undefined;
    const parentId =
      parent && parent.outlineLevel > 0 && (!set || set.has(parent.uid))
        ? externalIdOf(parent)
        : '';
    const assignee =
      doc.assignments
        .filter((a) => a.taskUid === t.uid)
        .map((a) => resources.get(a.resourceUid))
        .find((r) => r?.type === 'work' && r.email)?.email ?? '';
    const blockedBy = doc.relations
      .filter(
        (r) => r.successorUid === t.uid && r.type === 'FS' && (!set || set.has(r.predecessorUid)),
      )
      .map((r) => byUid.get(r.predecessorUid))
      .filter((p): p is Task => !!p)
      .map(externalIdOf)
      .join('|');
    const section = level1(t);
    rows.push(
      [
        externalIdOf(t),
        t.name,
        t.notes ?? '',
        dateOnly(t.start),
        dateOnly(t.finish),
        assignee,
        parentId,
        blockedBy,
        t.percentComplete >= 100 ? 'true' : 'false',
        t.milestone ? 'milestone' : 'task',
        section && section.uid !== t.uid ? section.name : '',
      ]
        .map(q)
        .join(','),
    );
  }
  return '﻿' + rows.join('\r\n') + '\r\n';
};

/** Minimal RFC 4180 parser (quotes, CRLF, BOM). */
export const parseCsv = (text: string): string[][] => {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;
  const src = text.startsWith('﻿') ? text.slice(1) : text;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i]!;
    if (inQuotes) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          cell += '"';
          i++;
        } else inQuotes = false;
      } else cell += ch;
    } else if (ch === '"') inQuotes = true;
    else if (ch === ',') {
      row.push(cell);
      cell = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else cell += ch;
  }
  if (cell !== '' || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows.filter((r) => r.some((c) => c !== ''));
};
