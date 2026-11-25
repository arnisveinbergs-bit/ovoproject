import type { ProjectDocument, Task } from '@ovoproject/core';
import type {
  OtCreateTask,
  OtCustomField,
  OtTask,
  OtUpdateTask,
  OtUser,
  RichTextDoc,
} from './types.js';

/** Field mapping between an OvoProject task and an OvoTask task. */

/** Custom field (Text30) that holds the OvoTask task id; its alias in files. */
export const LINK_FIELD_KEY = 'text30';
export const LINK_FIELD_INDEX = '30';
export const LINK_FIELD_ALIAS = 'OvoTaskID';
/** OvoTask-side custom fields (org library, created on first export). */
export const OT_FIELD_GUID = 'OvoProject GUID';
export const OT_FIELD_PERCENT = 'Percent complete';

export const linkedId = (t: Task): string | null => t.custom.text[LINK_FIELD_INDEX] ?? null;

/** Plain text of a Tiptap document (paragraph texts joined by newlines). */
export const richTextToPlain = (doc: RichTextDoc | null | undefined): string => {
  if (!doc?.content) return '';
  return doc.content
    .map((block) => (block.content ?? []).map((n) => n.text ?? '').join('') || block.text || '')
    .join('\n')
    .trim();
};

export const plainToRichText = (text: string | null): RichTextDoc | null => {
  if (!text || !text.trim()) return null;
  return {
    type: 'doc',
    content: text
      .split(/\r?\n/)
      .map((line) => ({ type: 'paragraph', content: line ? [{ type: 'text', text: line }] : [] })),
  };
};

/** ISO instant from OvoTask → wall-clock date at the given time ("YYYY-MM-DDTHH:mm:00"). */
export const isoToLocal = (iso: string | null, time: string): string | null => {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${time}:00`;
};

/** Wall-clock → ISO at noon UTC of that calendar day (whole-day dates in OvoTask). */
export const localToIsoDay = (local: string | null): string | null =>
  local ? `${local.slice(0, 10)}T12:00:00.000Z` : null;

export const percentOf = (ot: OtTask, percentFieldId: string | null): number => {
  if (ot.completed) return 100;
  if (percentFieldId) {
    const v = ot.fieldValues.find((f) => f.fieldId === percentFieldId)?.value;
    if (typeof v === 'number') return Math.max(0, Math.min(100, Math.round(v)));
  }
  return 0;
};

export const guidOf = (ot: OtTask, guidFieldId: string | null): string | null => {
  if (!guidFieldId) return null;
  const v = ot.fieldValues.find((f) => f.fieldId === guidFieldId)?.value;
  return typeof v === 'string' && v ? v : null;
};

export interface MappingContext {
  users: OtUser[];
  percentFieldId: string | null;
  guidFieldId: string | null;
  projectId: string;
  sectionId?: string | null;
}

const userFor = (
  doc: ProjectDocument,
  taskUid: number,
  ctx: MappingContext,
): { assigneeId: string | null; collaboratorIds: string[] } => {
  const byEmail = new Map(
    ctx.users.filter((u) => u.email).map((u) => [u.email!.toLowerCase(), u.id]),
  );
  const byName = new Map(ctx.users.map((u) => [u.name.toLowerCase(), u.id]));
  const ids: string[] = [];
  for (const a of doc.assignments.filter((x) => x.taskUid === taskUid)) {
    const r = doc.resources.find((x) => x.uid === a.resourceUid);
    if (!r || r.type !== 'work') continue;
    const id = (r.email && byEmail.get(r.email.toLowerCase())) || byName.get(r.name.toLowerCase());
    if (id && !ids.includes(id)) ids.push(id);
  }
  return { assigneeId: ids[0] ?? null, collaboratorIds: ids.slice(1) };
};

/** The comparable view of a task on either side (what the preview diffs). */
export interface MappedFields {
  title: string;
  notes: string;
  start: string | null; // YYYY-MM-DD
  finish: string | null;
  percentComplete: number;
  milestone: boolean;
  /** Has children (plan summary row / OvoTask task with subtasks). */
  summary: boolean;
  assigneeEmail: string | null;
  assigneeName: string | null;
  /** Predecessor keys: OvoTask ids on the remote side, plan uids (as "uid:n") locally. */
  predecessors: { key: string; lagDays: number }[];
  parentKey: string | null;
}

export const localFields = (doc: ProjectDocument, t: Task): MappedFields => {
  const assigned = doc.assignments
    .filter((a) => a.taskUid === t.uid)
    .map((a) => doc.resources.find((r) => r.uid === a.resourceUid))
    .filter((r) => r && r.type === 'work');
  const first = assigned[0];
  const minutesPerDay = doc.project.minutesPerDay;
  const parent = t.parentUid !== null ? doc.tasks.find((x) => x.uid === t.parentUid) : undefined;
  return {
    title: t.name,
    notes: t.notes ?? '',
    start: t.start ? t.start.slice(0, 10) : null,
    finish: t.finish ? t.finish.slice(0, 10) : null,
    percentComplete: Math.round(t.percentComplete),
    milestone: t.milestone,
    summary: t.summary,
    assigneeEmail: first?.email?.toLowerCase() ?? null,
    assigneeName: first?.name ?? null,
    predecessors: doc.relations
      .filter((r) => r.successorUid === t.uid && r.type === 'FS')
      .map((r) => {
        const pred = doc.tasks.find((x) => x.uid === r.predecessorUid);
        return {
          key: pred ? (linkedId(pred) ?? `uid:${pred.uid}`) : `uid:${r.predecessorUid}`,
          lagDays: Math.round(r.lag.minutes / minutesPerDay),
        };
      }),
    parentKey: parent && parent.outlineLevel > 0 ? (linkedId(parent) ?? `uid:${parent.uid}`) : null,
  };
};

export const remoteFields = (
  ot: OtTask,
  ctx: Pick<MappingContext, 'percentFieldId'>,
): MappedFields => ({
  title: ot.title,
  notes: richTextToPlain(ot.description),
  start: ot.startAt ? isoToLocal(ot.startAt, '08:00')!.slice(0, 10) : null,
  finish: ot.dueAt ? isoToLocal(ot.dueAt, '17:00')!.slice(0, 10) : null,
  percentComplete: percentOf(ot, ctx.percentFieldId),
  milestone: ot.kind === 'milestone',
  summary: (ot.subtaskCount ?? 0) > 0,
  assigneeEmail: ot.assignee?.email?.toLowerCase() ?? null,
  assigneeName: ot.assignee?.name ?? null,
  predecessors: (ot.dependencies?.blockedBy ?? []).map((d) => ({
    key: d.blockerTaskId,
    lagDays: d.lagDays,
  })),
  parentKey: ot.parentTaskId,
});

/**
 * Fields that differ between the two sides. Predecessors and parent are synced structurally
 * and not listed. Milestones compare finish only; a parent task without dates or progress in
 * OvoTask is not reported against the plan's rolled-up summary values.
 */
export const diffFields = (a: MappedFields, b: MappedFields): (keyof MappedFields)[] => {
  const out: (keyof MappedFields)[] = [];
  const milestone = a.milestone || b.milestone;
  const summary = a.summary || b.summary;
  for (const k of ['title', 'notes', 'start', 'finish', 'percentComplete', 'milestone'] as const) {
    if (k === 'start' && milestone) continue;
    // A missing date in OvoTask means "not set", not "clear it"; plan dates are always computed.
    if ((k === 'start' || k === 'finish') && (a[k] === null || b[k] === null)) continue;
    // Summary rows roll up dates and progress in the plan; OvoTask parents carry their own values.
    if (
      (k === 'start' || k === 'finish' || k === 'percentComplete' || k === 'milestone') &&
      summary
    )
      continue;
    if (a[k] !== b[k]) out.push(k);
  }
  // Summary rows cannot carry assignments in the plan, so an assignee on an OvoTask parent is not a difference.
  if (
    !summary &&
    (a.assigneeEmail ?? a.assigneeName?.toLowerCase() ?? null) !==
      (b.assigneeEmail ?? b.assigneeName?.toLowerCase() ?? null)
  )
    out.push('assigneeEmail');
  return out;
};

/** Body for creating / updating the OvoTask task from the plan task. */
export const toCreateBody = (
  doc: ProjectDocument,
  t: Task,
  ctx: MappingContext,
  parentOtId: string | null,
): OtCreateTask => {
  const u = userFor(doc, t.uid, ctx);
  return {
    title: t.name || `#${t.id}`,
    description: plainToRichText(t.notes),
    projects: parentOtId
      ? undefined
      : [{ projectId: ctx.projectId, ...(ctx.sectionId ? { sectionId: ctx.sectionId } : {}) }],
    parentTaskId: parentOtId,
    assigneeId: u.assigneeId,
    collaboratorIds: u.collaboratorIds,
    startAt: localToIsoDay(t.start),
    dueAt: localToIsoDay(t.finish),
    dueHasTime: false,
    kind: t.milestone ? 'milestone' : 'task',
  };
};

export const toUpdateBody = (
  doc: ProjectDocument,
  t: Task,
  ctx: MappingContext,
  fields: (keyof MappedFields)[],
): OtUpdateTask => {
  const body: OtUpdateTask = {};
  if (fields.includes('title')) body.title = t.name || `#${t.id}`;
  if (fields.includes('notes')) body.description = plainToRichText(t.notes);
  if (fields.includes('start')) body.startAt = localToIsoDay(t.start);
  if (fields.includes('finish')) {
    body.dueAt = localToIsoDay(t.finish);
    body.dueHasTime = false;
  }
  if (fields.includes('milestone')) body.kind = t.milestone ? 'milestone' : 'task';
  if (fields.includes('assigneeEmail')) body.assigneeId = userFor(doc, t.uid, ctx).assigneeId;
  if (fields.includes('percentComplete')) body.completed = t.percentComplete >= 100;
  return body;
};

export const findField = (fields: OtCustomField[], name: string): OtCustomField | undefined =>
  fields.find((f) => f.name.toLowerCase() === name.toLowerCase());
