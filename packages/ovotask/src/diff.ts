import {
  localToMs,
  msToLocal,
  WorkingCalendar,
  type ProjectDocument,
  type Task,
} from '@ovoproject/core';
import {
  diffFields,
  guidOf,
  linkedId,
  localFields,
  remoteFields,
  type MappedFields,
  type MappingContext,
} from './mapping.js';
import type { OtTask } from './types.js';

export type SyncDirection = 'export' | 'import';
export type ItemStatus = 'new' | 'changed' | 'deleted' | 'same';
/** Which side wins for an item: `local` pushes the plan to OvoTask, `remote` pulls OvoTask into the plan. */
export type Side = 'local' | 'remote' | 'skip';

export interface PreviewItem {
  /** Stable key: the OvoTask id when linked, else `uid:<n>`. */
  key: string;
  status: ItemStatus;
  localUid: number | null;
  remoteId: string | null;
  local: MappedFields | null;
  remote: MappedFields | null;
  changedFields: (keyof MappedFields)[];
  side: Side;
  /** Human-readable notes (non-FS links skipped, unresolved assignee, …), as message keys with params. */
  warnings: { key: string; params?: Record<string, string | number> }[];
}

export interface Preview {
  direction: SyncDirection;
  items: PreviewItem[];
  counts: Record<ItemStatus, number>;
}

/** Match local plan tasks and OvoTask tasks by OvoTaskID (Text30), then by GUID. */
export const matchTasks = (
  doc: ProjectDocument,
  localTasks: readonly Task[],
  remote: readonly OtTask[],
  ctx: Pick<MappingContext, 'guidFieldId'>,
): { pairs: { local: Task; remote: OtTask }[]; localOnly: Task[]; remoteOnly: OtTask[] } => {
  const byId = new Map(remote.map((r) => [r.id, r]));
  const byGuid = new Map<string, OtTask>();
  for (const r of remote) {
    const g = guidOf(r, ctx.guidFieldId);
    if (g) byGuid.set(g, r);
  }
  const used = new Set<string>();
  const pairs: { local: Task; remote: OtTask }[] = [];
  const localOnly: Task[] = [];
  for (const t of localTasks) {
    const id = linkedId(t);
    let r = id ? byId.get(id) : undefined;
    if (!r && t.guid) r = byGuid.get(t.guid);
    if (r && !used.has(r.id)) {
      used.add(r.id);
      pairs.push({ local: t, remote: r });
    } else localOnly.push(t);
  }
  void doc;
  return { pairs, localOnly, remoteOnly: remote.filter((r) => !used.has(r.id)) };
};

/**
 * Build the synchronisation preview. `localUids` limits the plan side (selection export);
 * null means every real task (summary rows included, blank rows excluded; the project
 * summary row is never exchanged).
 */
export const buildPreview = (
  doc: ProjectDocument,
  localUids: readonly number[] | null,
  remote: readonly OtTask[],
  ctx: MappingContext,
  direction: SyncDirection,
): Preview => {
  const wanted = localUids ? new Set(localUids) : null;
  const localTasks = doc.tasks.filter(
    (t) => t.outlineLevel > 0 && !t.blank && (!wanted || wanted.has(t.uid)),
  );
  const { pairs, remoteOnly } = matchTasks(doc, localTasks, remote, ctx);
  const items: PreviewItem[] = [];
  const sourceSide: Side = direction === 'export' ? 'local' : 'remote';
  // OvoTask dates may fall on non-working days; the plan can only start on the next and finish on
  // the previous working day, so compare against those.
  const cals = WorkingCalendar.buildAll(doc);
  const cal =
    (doc.project.defaultCalendarUid !== null
      ? cals.get(doc.project.defaultCalendarUid)
      : undefined) ?? WorkingCalendar.standard();
  const snap = (f: MappedFields): MappedFields => ({
    ...f,
    start: f.start
      ? msToLocal(cal.nextWorkingTime(localToMs(`${f.start}T08:00:00`))).slice(0, 10)
      : null,
    finish: f.finish
      ? msToLocal(cal.prevWorkingTime(localToMs(`${f.finish}T17:00:00`))).slice(0, 10)
      : null,
  });

  const warningsFor = (t: Task): PreviewItem['warnings'] => {
    const w: PreviewItem['warnings'] = [];
    const nonFs = doc.relations.filter((r) => r.successorUid === t.uid && r.type !== 'FS');
    if (nonFs.length)
      w.push({
        key: 'warn.nonFsLinks',
        params: { count: nonFs.length, types: [...new Set(nonFs.map((r) => r.type))].join(', ') },
      });
    const assigned = doc.assignments
      .filter((a) => a.taskUid === t.uid)
      .map((a) => doc.resources.find((r) => r.uid === a.resourceUid))
      .filter((r): r is NonNullable<typeof r> => !!r && r.type === 'work');
    for (const r of assigned) {
      const found = ctx.users.some(
        (u) =>
          (r.email && u.email && u.email.toLowerCase() === r.email.toLowerCase()) ||
          u.name.toLowerCase() === r.name.toLowerCase(),
      );
      if (!found) w.push({ key: 'warn.unknownUser', params: { name: r.name } });
    }
    return w;
  };

  for (const t of localTasks) {
    const pair = pairs.find((p) => p.local.uid === t.uid);
    const local = localFields(doc, t);
    if (pair) {
      const remoteF = snap(remoteFields(pair.remote, ctx));
      const changed = diffFields(local, remoteF);
      items.push({
        key: pair.remote.id,
        status: changed.length ? 'changed' : 'same',
        localUid: t.uid,
        remoteId: pair.remote.id,
        local,
        remote: remoteF,
        changedFields: changed,
        side: changed.length ? sourceSide : 'skip',
        warnings: direction === 'export' ? warningsFor(t) : [],
      });
    } else if (linkedId(t) && direction === 'import') {
      // Linked before, gone in OvoTask.
      items.push({
        key: `uid:${t.uid}`,
        status: 'deleted',
        localUid: t.uid,
        remoteId: linkedId(t),
        local,
        remote: null,
        changedFields: [],
        side: 'remote',
        warnings: [],
      });
    } else {
      items.push({
        key: `uid:${t.uid}`,
        status: 'new',
        localUid: t.uid,
        remoteId: null,
        local,
        remote: null,
        changedFields: [],
        side: direction === 'export' ? 'local' : 'skip',
        warnings: direction === 'export' ? warningsFor(t) : [],
      });
    }
  }
  for (const r of remoteOnly) {
    const remoteF = remoteFields(r, ctx);
    const wasLinked = !!guidOf(r, ctx.guidFieldId);
    if (direction === 'export') {
      // Only tasks that OvoProject once exported count as "deleted locally"; other OvoTask tasks are left alone.
      if (wasLinked && !wanted)
        items.push({
          key: r.id,
          status: 'deleted',
          localUid: null,
          remoteId: r.id,
          local: null,
          remote: remoteF,
          changedFields: [],
          side: 'skip',
          warnings: [],
        });
    } else {
      items.push({
        key: r.id,
        status: 'new',
        localUid: null,
        remoteId: r.id,
        local: null,
        remote: remoteF,
        changedFields: [],
        side: 'remote',
        warnings: [],
      });
    }
  }
  const counts: Record<ItemStatus, number> = { new: 0, changed: 0, deleted: 0, same: 0 };
  for (const it of items) counts[it.status]++;
  return { direction, items, counts };
};
