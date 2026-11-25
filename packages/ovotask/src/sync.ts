import {
  addRelation,
  addResource,
  assignResource,
  localToMs,
  makeTask,
  nextUid,
  removeRelation,
  removeTasks,
  renumber,
  reschedule,
  setCustomFieldAlias,
  setCustomFieldValue,
  setPercentComplete,
  setTaskNotes,
  nameTask,
  subtreeEnd,
  WorkingCalendar,
  type ProjectDocument,
  type Task,
} from '@ovoproject/core';
import type { OvoTaskClient } from './client.js';
import type { Preview } from './diff.js';
import {
  LINK_FIELD_ALIAS,
  LINK_FIELD_KEY,
  OT_FIELD_GUID,
  OT_FIELD_PERCENT,
  findField,
  isoToLocal,
  linkedId,
  richTextToPlain,
  toCreateBody,
  toUpdateBody,
  type MappingContext,
} from './mapping.js';
import type { OtCustomField, OtTask } from './types.js';

/** The document holder the sync writes through (a `DocumentSession` fits). */
export interface DocHost {
  readonly doc: ProjectDocument;
  update(label: string, recipe: (draft: ProjectDocument) => void): unknown;
}

export interface SyncProgress {
  done: number;
  total: number;
  message: string;
}

export interface SyncOptions {
  /** Import target: new tasks go under this summary task (null = top level). */
  importUnderUid?: number | null;
  /** Write the OvoProject GUID back to OvoTask for imported tasks (needs a write token). */
  writeBackGuids?: boolean;
  onProgress?: (p: SyncProgress) => void;
  /** GUID generator (overridable in tests). */
  uuid?: () => string;
}

export interface SyncResult {
  created: { local: number; remote: number };
  updated: { local: number; remote: number };
  deleted: { local: number; remote: number };
  links: { created: number; removed: number; skipped: number };
  errors: { key: string; message: string }[];
}

const defaultUuid = (): string =>
  (globalThis.crypto?.randomUUID
    ? globalThis.crypto.randomUUID()
    : `${Date.now().toString(16)}-${Math.random().toString(16).slice(2)}`
  ).toUpperCase();

/** Make sure the OvoTask org has the integration's custom fields and that the project shows them. */
export const ensureRemoteFields = async (
  client: OvoTaskClient,
  projectId: string,
): Promise<{ guidFieldId: string; percentFieldId: string; fields: OtCustomField[] }> => {
  const fields = await client.customFields();
  let guid = findField(fields, OT_FIELD_GUID);
  if (!guid) {
    guid = await client.createCustomField(
      OT_FIELD_GUID,
      'text',
      'OvoProject task identifier (managed by OvoProject)',
    );
    fields.push(guid);
  }
  let percent = findField(fields, OT_FIELD_PERCENT);
  if (!percent) {
    percent = await client.createCustomField(
      OT_FIELD_PERCENT,
      'number',
      'Percent complete, synchronised from OvoProject',
    );
    fields.push(percent);
  }
  for (const f of [guid, percent]) {
    try {
      await client.attachFieldToProject(projectId, f.id, f === percent);
    } catch {
      /* already attached */
    }
  }
  return { guidFieldId: guid.id, percentFieldId: percent.id, fields };
};

/** Read-only variant for previews: resolves field ids without creating anything. */
export const lookupRemoteFields = async (
  client: OvoTaskClient,
): Promise<{ guidFieldId: string | null; percentFieldId: string | null }> => {
  const fields = await client.customFields();
  return {
    guidFieldId: findField(fields, OT_FIELD_GUID)?.id ?? null,
    percentFieldId: findField(fields, OT_FIELD_PERCENT)?.id ?? null,
  };
};

const ensureLinkAlias = (doc: ProjectDocument): void => {
  const def = doc.customFields?.find((f) => f.kind === 'text' && f.index === 30);
  if (!def?.alias) setCustomFieldAlias(LINK_FIELD_KEY, LINK_FIELD_ALIAS)(doc);
};

/** Depth-first plan order so parents are created before children. */
const planOrder = (doc: ProjectDocument, uids: Iterable<number>): Task[] => {
  const want = new Set(uids);
  return doc.tasks.filter((t) => want.has(t.uid));
};

const lagMinutes = (doc: ProjectDocument, days: number): number =>
  Math.round(days * doc.project.minutesPerDay);

/** Insert a task as the last child of `parentUid` (null = last top-level row). */
const appendChild = (doc: ProjectDocument, parentUid: number | null, name: string): number => {
  const uid = nextUid(doc);
  if (parentUid === null) {
    const root = doc.tasks.find((t) => t.outlineLevel === 0);
    // Before trailing blank rows, so a fresh plan does not start with an empty line.
    let pos = doc.tasks.length;
    while (pos > 1 && doc.tasks[pos - 1]!.blank) pos--;
    doc.tasks.splice(pos, 0, makeTask(doc, uid, root ? root.uid : null, 1, { name }));
  } else {
    const i = doc.tasks.findIndex((t) => t.uid === parentUid);
    const parent = doc.tasks[i]!;
    const end = subtreeEnd(doc, i);
    doc.tasks.splice(end + 1, 0, makeTask(doc, uid, parent.uid, parent.outlineLevel + 1, { name }));
    parent.expanded = true;
  }
  renumber(doc);
  return uid;
};

const resourceFor = (
  doc: ProjectDocument,
  user: { name: string; email: string | null },
): number => {
  const existing = doc.resources.find(
    (r) =>
      r.type === 'work' &&
      ((user.email && r.email && r.email.toLowerCase() === user.email.toLowerCase()) ||
        r.name.toLowerCase() === user.name.toLowerCase()),
  );
  if (existing) return existing.uid;
  return addResource({ name: user.name, email: user.email ?? null })(doc);
};

/** Apply OvoTask field values to a local task (used for pulls). */
const pullFields = (doc: ProjectDocument, uid: number, ot: OtTask, ctx: MappingContext): void => {
  const t = doc.tasks.find((x) => x.uid === uid)!;
  if (t.name !== ot.title) nameTask(uid, ot.title)(doc);
  const notes = richTextToPlain(ot.description) || null;
  if ((t.notes ?? null) !== notes) setTaskNotes(uid, notes)(doc);
  if (!t.summary) {
    const start = isoToLocal(ot.startAt, '08:00');
    const finish = isoToLocal(ot.dueAt, '17:00');
    const isMilestone = ot.kind === 'milestone';
    if (t.mode === 'manual') {
      if (start) t.start = start;
      if (finish) t.finish = finish;
    } else if (isMilestone) {
      t.duration = { minutes: 0, unit: 'd' };
      t.milestone = true;
      const at = finish ?? start;
      if (at) {
        t.constraintType = 'startNoEarlierThan';
        t.constraintDate = `${at.slice(0, 10)}T08:00:00`;
      }
    } else if (start && finish) {
      const cals = WorkingCalendar.buildAll(doc);
      const cal =
        (t.calendarUid !== null ? cals.get(t.calendarUid) : undefined) ??
        (doc.project.defaultCalendarUid !== null
          ? cals.get(doc.project.defaultCalendarUid)
          : undefined) ??
        WorkingCalendar.standard();
      const minutes = Math.max(
        0,
        Math.round(cal.workingMsBetween(localToMs(start), localToMs(finish)) / 60_000),
      );
      t.duration = { minutes, unit: 'd' };
      t.estimated = false;
      t.milestone = false;
      t.constraintType = 'startNoEarlierThan';
      t.constraintDate = start;
    } else if (start) {
      t.milestone = false;
      t.constraintType = 'startNoEarlierThan';
      t.constraintDate = start;
    } else if (finish) {
      t.milestone = false;
      t.constraintType = 'finishNoEarlierThan';
      t.constraintDate = finish;
    }
    reschedule(doc);
    const percent = ot.completed
      ? 100
      : (() => {
          const v = ctx.percentFieldId
            ? ot.fieldValues.find((f) => f.fieldId === ctx.percentFieldId)?.value
            : undefined;
          return typeof v === 'number' ? v : 0;
        })();
    if (Math.round(t.percentComplete) !== percent) setPercentComplete(uid, percent)(doc);
  }
  const people = [ot.assignee, ...(ot.collaborators ?? [])].filter(
    (u): u is NonNullable<typeof u> => !!u,
  );
  if (people.length && !t.summary) {
    // Keep the dates OvoTask gave us: effort-driven shortening must not apply while importing.
    const duration = t.duration ? { ...t.duration } : null;
    for (const u of people) {
      const ruid = resourceFor(doc, u);
      if (!doc.assignments.some((a) => a.taskUid === uid && a.resourceUid === ruid))
        assignResource(uid, ruid)(doc);
    }
    if (duration) t.duration = duration;
    reschedule(doc);
  }
  setCustomFieldValue(uid, LINK_FIELD_KEY, ot.id)(doc);
  ensureLinkAlias(doc);
};

/**
 * Apply a preview: every item whose side is `local` is pushed to OvoTask, every item whose
 * side is `remote` is pulled into the plan; `skip` leaves both untouched. Dependencies are
 * reconciled afterwards among the tasks that are linked on both sides.
 */
export const applyPreview = async (
  host: DocHost,
  preview: Preview,
  client: OvoTaskClient,
  ctx: MappingContext,
  remote: readonly OtTask[],
  options: SyncOptions = {},
): Promise<SyncResult> => {
  const uuid = options.uuid ?? defaultUuid;
  const result: SyncResult = {
    created: { local: 0, remote: 0 },
    updated: { local: 0, remote: 0 },
    deleted: { local: 0, remote: 0 },
    links: { created: 0, removed: 0, skipped: 0 },
    errors: [],
  };
  const active = preview.items.filter((it) => it.side !== 'skip' && it.status !== 'same');
  const total = active.length + 1;
  let done = 0;
  const progress = (message: string) => options.onProgress?.({ done, total, message });

  const remoteById = new Map(remote.map((r) => [r.id, r]));
  /** local uid → OvoTask id, kept current while creating. */
  const idOf = new Map<number, string>();
  for (const t of host.doc.tasks) {
    const id = linkedId(t);
    if (id) idOf.set(t.uid, id);
  }
  const uidOf = new Map<string, number>();
  for (const [uid, id] of idOf) uidOf.set(id, uid);

  const pushes = active.filter((it) => it.side === 'local');
  const pulls = active.filter((it) => it.side === 'remote');

  // ---- Push: create / update / delete in OvoTask -------------------------------------------
  const needGuid = pushes
    .filter(
      (it) => it.localUid !== null && !host.doc.tasks.find((t) => t.uid === it.localUid)?.guid,
    )
    .map((it) => it.localUid!);
  if (needGuid.length) {
    host.update('ovotask.guids', (d) => {
      for (const uid of needGuid) {
        const t = d.tasks.find((x) => x.uid === uid);
        if (t && !t.guid) t.guid = uuid();
      }
    });
  }
  const writeBacks: { uid: number; id: string }[] = [];
  for (const it of planOrder(
    host.doc,
    pushes.filter((p) => p.status === 'new' && p.localUid !== null).map((p) => p.localUid!),
  )) {
    progress(it.name);
    try {
      const parentUid = it.parentUid;
      const parentOt =
        parentUid !== null && host.doc.tasks.find((x) => x.uid === parentUid)?.outlineLevel
          ? (idOf.get(parentUid) ?? null)
          : null;
      const created = await client.createTask(toCreateBody(host.doc, it, ctx, parentOt));
      idOf.set(it.uid, created.id);
      uidOf.set(created.id, it.uid);
      remoteById.set(created.id, created);
      writeBacks.push({ uid: it.uid, id: created.id });
      if (ctx.guidFieldId && it.guid)
        await client.setFieldValue(created.id, ctx.guidFieldId, it.guid);
      if (ctx.percentFieldId && !it.summary)
        await client.setFieldValue(created.id, ctx.percentFieldId, Math.round(it.percentComplete));
      if (it.percentComplete >= 100) await client.completeTask(created.id, true);
      result.created.remote++;
    } catch (e) {
      result.errors.push({ key: `uid:${it.uid}`, message: (e as Error).message });
    }
    done++;
  }
  if (writeBacks.length) {
    host.update('ovotask.link', (d) => {
      for (const w of writeBacks) setCustomFieldValue(w.uid, LINK_FIELD_KEY, w.id)(d);
      ensureLinkAlias(d);
    });
  }
  for (const it of pushes.filter(
    (p) => p.status === 'changed' && p.localUid !== null && p.remoteId,
  )) {
    const t = host.doc.tasks.find((x) => x.uid === it.localUid)!;
    progress(t.name);
    try {
      const body = toUpdateBody(host.doc, t, ctx, it.changedFields);
      const current = remoteById.get(it.remoteId!);
      if (Object.keys(body).length) await client.updateTask(it.remoteId!, body, current?.version);
      if (it.changedFields.includes('percentComplete') && ctx.percentFieldId && !t.summary)
        await client.setFieldValue(it.remoteId!, ctx.percentFieldId, Math.round(t.percentComplete));
      if (
        ctx.guidFieldId &&
        t.guid &&
        !current?.fieldValues.some((f) => f.fieldId === ctx.guidFieldId && f.value === t.guid)
      )
        await client.setFieldValue(it.remoteId!, ctx.guidFieldId, t.guid);
      result.updated.remote++;
    } catch (e) {
      result.errors.push({ key: it.key, message: (e as Error).message });
    }
    done++;
  }
  for (const it of pushes.filter((p) => p.status === 'deleted' && p.remoteId)) {
    progress(it.remote?.title ?? it.key);
    try {
      await client.deleteTask(it.remoteId!);
      remoteById.delete(it.remoteId!);
      result.deleted.remote++;
    } catch (e) {
      result.errors.push({ key: it.key, message: (e as Error).message });
    }
    done++;
  }

  // ---- Pull: create / update / delete in the plan -----------------------------------------
  const newRemote = pulls
    .filter((p) => p.status === 'new' && p.remoteId)
    .map((p) => remoteById.get(p.remoteId!))
    .filter((r): r is OtTask => !!r);
  if (newRemote.length) {
    // Parents first: sort by depth in the remote tree, then by number.
    const byId = new Map(newRemote.map((r) => [r.id, r]));
    const depth = (r: OtTask): number =>
      r.parentTaskId && byId.has(r.parentTaskId) ? 1 + depth(byId.get(r.parentTaskId)!) : 0;
    newRemote.sort(
      (a, b) =>
        depth(a) - depth(b) ||
        (a.positionInParent ?? a.number) - (b.positionInParent ?? b.number) ||
        a.number - b.number,
    );
    host.update('ovotask.import', (d) => {
      for (const r of newRemote) {
        const parentUid =
          (r.parentTaskId ? uidOf.get(r.parentTaskId) : undefined) ??
          options.importUnderUid ??
          null;
        const uid = appendChild(d, parentUid, r.title);
        const t = d.tasks.find((x) => x.uid === uid)!;
        t.guid =
          (ctx.guidFieldId &&
            (r.fieldValues.find((f) => f.fieldId === ctx.guidFieldId)?.value as
              string | undefined)) ||
          uuid();
        uidOf.set(r.id, uid);
        idOf.set(uid, r.id);
      }
      renumber(d);
      for (const r of newRemote) pullFields(d, uidOf.get(r.id)!, r, ctx);
    });
    result.created.local += newRemote.length;
    done += newRemote.length;
    progress('');
  }
  const changedRemote = pulls.filter(
    (p) => p.status === 'changed' && p.localUid !== null && p.remoteId,
  );
  if (changedRemote.length) {
    host.update('ovotask.pull', (d) => {
      for (const it of changedRemote) {
        const r = remoteById.get(it.remoteId!);
        if (r) pullFields(d, it.localUid!, r, ctx);
      }
    });
    result.updated.local += changedRemote.length;
    done += changedRemote.length;
  }
  const deletedLocal = pulls
    .filter((p) => p.status === 'deleted' && p.localUid !== null)
    .map((p) => p.localUid!);
  if (deletedLocal.length) {
    host.update('ovotask.deleteLocal', (d) => {
      removeTasks(deletedLocal)(d);
    });
    for (const uid of deletedLocal) {
      const id = idOf.get(uid);
      if (id) uidOf.delete(id);
      idOf.delete(uid);
    }
    result.deleted.local += deletedLocal.length;
    done += deletedLocal.length;
  }

  // ---- GUID write-back for pulled tasks -----------------------------------------------------
  if (options.writeBackGuids && ctx.guidFieldId) {
    for (const r of newRemote) {
      const uid = uidOf.get(r.id);
      const t = uid !== undefined ? host.doc.tasks.find((x) => x.uid === uid) : undefined;
      const has = r.fieldValues.some((f) => f.fieldId === ctx.guidFieldId && f.value);
      if (t?.guid && !has) {
        try {
          await client.setFieldValue(r.id, ctx.guidFieldId, t.guid);
        } catch (e) {
          result.errors.push({ key: r.id, message: (e as Error).message });
        }
      }
    }
  }

  // ---- Dependencies among linked tasks ------------------------------------------------------
  progress('links');
  const touched = new Set<number>();
  for (const it of active) {
    if (it.localUid !== null) touched.add(it.localUid);
    else if (it.remoteId && uidOf.has(it.remoteId)) touched.add(uidOf.get(it.remoteId)!);
  }
  const doc = host.doc;
  const pushUids = new Set(pushes.map((p) => p.localUid).filter((u): u is number => u !== null));
  const pullUids = new Set(
    pulls
      .map((p) =>
        p.localUid !== null ? p.localUid : p.remoteId ? (uidOf.get(p.remoteId) ?? null) : null,
      )
      .filter((u): u is number => u !== null),
  );
  const localAdds: { pred: number; succ: number; lag: number }[] = [];
  const localRemoves: { pred: number; succ: number }[] = [];
  for (const uid of touched) {
    const id = idOf.get(uid);
    if (!id) continue;
    const r = remoteById.get(id);
    const t = doc.tasks.find((x) => x.uid === uid);
    if (!t) continue;
    const localLinks = doc.relations.filter((x) => x.successorUid === uid);
    const localFs = localLinks.filter((x) => x.type === 'FS' && idOf.has(x.predecessorUid));
    result.links.skipped += localLinks.filter((x) => x.type !== 'FS').length;
    const remoteDeps =
      r?.dependencies?.blockedBy ??
      (r
        ? await client
            .dependencies(id)
            .then((x) => x.blockedBy)
            .catch(() => [])
        : []);
    if (pushUids.has(uid)) {
      for (const l of localFs) {
        const predId = idOf.get(l.predecessorUid)!;
        if (!remoteDeps.some((dep) => dep.blockerTaskId === predId)) {
          try {
            await client.createDependency(
              predId,
              id,
              Math.round(l.lag.minutes / doc.project.minutesPerDay),
            );
            result.links.created++;
          } catch (e) {
            result.errors.push({ key: id, message: (e as Error).message });
          }
        }
      }
      for (const dep of remoteDeps) {
        const predUid = uidOf.get(dep.blockerTaskId);
        if (predUid !== undefined && !localFs.some((l) => l.predecessorUid === predUid)) {
          try {
            await client.deleteDependency(id, dep.id);
            result.links.removed++;
          } catch (e) {
            result.errors.push({ key: id, message: (e as Error).message });
          }
        }
      }
    } else if (pullUids.has(uid)) {
      for (const dep of remoteDeps) {
        const predUid = uidOf.get(dep.blockerTaskId);
        if (predUid === undefined) continue;
        if (!localLinks.some((l) => l.predecessorUid === predUid))
          localAdds.push({ pred: predUid, succ: uid, lag: dep.lagDays });
      }
      for (const l of localFs) {
        const predId = idOf.get(l.predecessorUid)!;
        if (!remoteDeps.some((dep) => dep.blockerTaskId === predId))
          localRemoves.push({ pred: l.predecessorUid, succ: uid });
      }
    }
  }
  if (localAdds.length || localRemoves.length) {
    host.update('ovotask.links', (d) => {
      for (const l of localRemoves) removeRelation(l.pred, l.succ)(d);
      for (const l of localAdds)
        addRelation(l.pred, l.succ, 'FS', { minutes: lagMinutes(d, l.lag), unit: 'd' })(d);
    });
    result.links.created += localAdds.length;
    result.links.removed += localRemoves.length;
  }
  done = total;
  progress('');
  return result;
};
