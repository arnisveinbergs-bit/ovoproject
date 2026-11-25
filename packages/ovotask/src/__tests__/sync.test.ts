import {
  DocumentSession,
  addRelation,
  emptyProjectDocument,
  insertTask,
  nameTask,
  setDuration,
  setPercentComplete,
  setProjectStart,
  setTaskNotes,
  type ProjectDocument,
} from '@ovoproject/core';
import { describe, expect, it } from 'vitest';
import { OvoTaskClient } from '../client.js';
import { buildPreview } from '../diff.js';
import {
  LINK_FIELD_ALIAS,
  linkedId,
  plainToRichText,
  richTextToPlain,
  type MappingContext,
} from '../mapping.js';
import { applyPreview, ensureRemoteFields } from '../sync.js';
import { FakeOvoTask } from './fake-server.js';

const makePlan = (): DocumentSession => {
  const s = new DocumentSession(emptyProjectDocument());
  s.update('setup', (d) => {
    setProjectStart('2026-01-05T08:00:00')(d);
    const a = insertTask(null, { name: 'Phase A' })(d);
    const b = insertTask(null, { name: 'Design' })(d);
    const c = insertTask(null, { name: 'Build' })(d);
    void a;
    setDuration(b, { minutes: 480 * 3, unit: 'd' })(d);
    setDuration(c, { minutes: 480 * 2, unit: 'd' })(d);
    setTaskNotes(b, 'First line\nSecond line')(d);
    setPercentComplete(b, 50)(d);
    addRelation(b, c, 'FS', { minutes: 480, unit: 'd' })(d);
  });
  return s;
};

const setup = async () => {
  const server = new FakeOvoTask();
  const client = new OvoTaskClient(
    { baseUrl: 'http://fake', token: 'ovk_test', orgId: 'org-1' },
    server.fetch,
  );
  const fields = await ensureRemoteFields(client, 'p-1');
  const ctx: MappingContext = {
    users: await client.users(),
    percentFieldId: fields.percentFieldId,
    guidFieldId: fields.guidFieldId,
    projectId: 'p-1',
  };
  return { server, client, ctx };
};

let n = 0;
const uuid = () => `GUID-${++n}`;

describe('mapping', () => {
  it('round-trips plain text through Tiptap paragraphs', () => {
    expect(richTextToPlain(plainToRichText('a\n\nb'))).toBe('a\n\nb');
    expect(plainToRichText('')).toBeNull();
  });
});

describe('export → OvoTask', () => {
  it('creates tasks, writes OvoTaskID back and links FS dependencies', async () => {
    const { server, client, ctx } = await setup();
    const plan = makePlan();
    const preview = buildPreview(plan.doc, null, await client.tasksOfProject('p-1'), ctx, 'export');
    expect(preview.counts).toEqual({ new: 3, changed: 0, deleted: 0, same: 0 });
    const res = await applyPreview(plan, preview, client, ctx, [], { uuid });
    expect(res.errors).toEqual([]);
    expect(res.created.remote).toBe(3);
    expect(res.links.created).toBe(1);
    expect(server.tasks.size).toBe(3);
    const design = [...server.tasks.values()].find((t) => t.title === 'Design')!;
    expect(design.startAt).toBe('2026-01-05T12:00:00.000Z');
    expect(design.dueAt).toBe('2026-01-07T12:00:00.000Z');
    expect(richTextToPlain(design.description)).toBe('First line\nSecond line');
    expect(design.fieldValues.find((f) => f.fieldId === ctx.percentFieldId)?.value).toBe(50);
    expect(design.fieldValues.find((f) => f.fieldId === ctx.guidFieldId)?.value).toMatch(/^GUID-/);
    const dep = [...server.deps.values()][0]!;
    expect(dep.blockerTaskId).toBe(design.id);
    expect(dep.lagDays).toBe(1);
    // Link written to Text30 with the alias.
    const local = plan.doc.tasks.find((t) => t.name === 'Design')!;
    expect(linkedId(local)).toBe(design.id);
    expect(plan.doc.customFields.find((f) => f.kind === 'text' && f.index === 30)?.alias).toBe(
      LINK_FIELD_ALIAS,
    );
    // Second export: nothing new, nothing changed.
    const again = buildPreview(plan.doc, null, await client.tasksOfProject('p-1'), ctx, 'export');
    expect(again.counts).toEqual({ new: 0, changed: 0, deleted: 0, same: 3 });
  });

  it('updates changed tasks instead of duplicating them and deletes remote tasks removed from the plan', async () => {
    const { server, client, ctx } = await setup();
    const plan = makePlan();
    await applyPreview(plan, buildPreview(plan.doc, null, [], ctx, 'export'), client, ctx, [], {
      uuid,
    });
    plan.update('edit', (d) => {
      const b = d.tasks.find((t) => t.name === 'Design')!;
      nameTask(b.uid, 'Design v2')(d);
      setPercentComplete(b.uid, 100)(d);
    });
    let remote = await client.tasksOfProject('p-1');
    let preview = buildPreview(plan.doc, null, remote, ctx, 'export');
    expect(preview.counts.changed).toBe(1);
    expect(preview.items.find((i) => i.status === 'changed')!.changedFields.sort()).toEqual([
      'percentComplete',
      'title',
    ]);
    let res = await applyPreview(plan, preview, client, ctx, remote, { uuid });
    expect(res.errors).toEqual([]);
    expect(res.updated.remote).toBe(1);
    const design = [...server.tasks.values()].find((t) => t.title === 'Design v2')!;
    expect(design.completed).toBe(true);
    expect(server.tasks.size).toBe(3);
    // Delete locally → preview reports a remote task to delete; user chooses the local side.
    plan.update('delete', (d) => {
      d.tasks.splice(
        d.tasks.findIndex((t) => t.name === 'Build'),
        1,
      );
    });
    remote = await client.tasksOfProject('p-1');
    preview = buildPreview(plan.doc, null, remote, ctx, 'export');
    expect(preview.counts.deleted).toBe(1);
    const del = preview.items.find((i) => i.status === 'deleted')!;
    expect(del.side).toBe('skip');
    del.side = 'local';
    res = await applyPreview(plan, preview, client, ctx, remote, { uuid });
    expect(res.deleted.remote).toBe(1);
    expect(server.tasks.size).toBe(2);
  });

  it('keeps hierarchy: children get parentTaskId', async () => {
    const { server, client, ctx } = await setup();
    const plan = new DocumentSession(emptyProjectDocument());
    plan.update('setup', (d) => {
      setProjectStart('2026-01-05T08:00:00')(d);
      const p = insertTask(null, { name: 'Parent' })(d);
      const c = insertTask(null, { name: 'Child' })(d);
      const t = d.tasks.find((x) => x.uid === c)!;
      t.parentUid = p;
      t.outlineLevel = 2;
    });
    await applyPreview(plan, buildPreview(plan.doc, null, [], ctx, 'export'), client, ctx, [], {
      uuid,
    });
    const parent = [...server.tasks.values()].find((t) => t.title === 'Parent')!;
    const child = [...server.tasks.values()].find((t) => t.title === 'Child')!;
    expect(child.parentTaskId).toBe(parent.id);
  });
});

describe('import ← OvoTask', () => {
  it('creates local tasks with dates, notes, percent, assignee, hierarchy and links', async () => {
    const { server, client, ctx } = await setup();
    const parent = server.addTask({ title: 'Remote parent', assignee: server.users[0]! });
    const a = server.addTask({
      title: 'Remote A',
      parentTaskId: parent.id,
      startAt: '2026-02-02T12:00:00.000Z',
      dueAt: '2026-02-04T12:00:00.000Z',
      assignee: server.users[1]!,
      collaborators: [server.users[0]!],
      description: plainToRichText('Notes here'),
    });
    const b = server.addTask({
      title: 'Remote B',
      parentTaskId: parent.id,
      startAt: '2026-02-05T12:00:00.000Z',
      dueAt: '2026-02-05T12:00:00.000Z',
      completed: true,
    });
    const ms = server.addTask({
      title: 'Go live',
      kind: 'milestone',
      dueAt: '2026-02-10T12:00:00.000Z',
    });
    server.deps.set('d-1', {
      id: 'd-1',
      blockerTaskId: a.id,
      blockedTaskId: b.id,
      lagDays: 0,
      type: 'finish_to_start',
    });
    void ms;
    const plan = new DocumentSession(emptyProjectDocument());
    plan.update('start', (d) => {
      setProjectStart('2026-02-02T08:00:00')(d);
    });
    const remote = await client.tasksOfProject('p-1');
    expect(remote).toHaveLength(4);
    const preview = buildPreview(plan.doc, null, remote, ctx, 'import');
    expect(preview.counts.new).toBe(4);
    const res = await applyPreview(plan, preview, client, ctx, remote, {
      uuid,
      writeBackGuids: true,
    });
    expect(res.errors).toEqual([]);
    const doc: ProjectDocument = plan.doc;
    const names = doc.tasks
      .filter((t) => t.outlineLevel > 0)
      .map((t) => `${t.outlineLevel}:${t.name}`);
    expect(names).toEqual(['1:Remote parent', '2:Remote A', '2:Remote B', '1:Go live']);
    const la = doc.tasks.find((t) => t.name === 'Remote A')!;
    expect(la.start).toBe('2026-02-02T08:00:00');
    expect(la.finish).toBe('2026-02-04T17:00:00');
    expect(la.notes).toBe('Notes here');
    expect(linkedId(la)).toBe(a.id);
    expect(doc.resources.map((r) => r.name).sort()).toEqual(['Anna Bērziņa', 'Jānis Ozols']);
    expect(doc.assignments.filter((x) => x.taskUid === la.uid)).toHaveLength(2);
    // Parent tasks get no assignment (summary rows cannot carry one).
    expect(
      doc.assignments.some(
        (x) => x.taskUid === doc.tasks.find((t) => t.name === 'Remote parent')!.uid,
      ),
    ).toBe(false);
    const lb = doc.tasks.find((t) => t.name === 'Remote B')!;
    expect(lb.percentComplete).toBe(100);
    expect(doc.relations).toEqual([
      expect.objectContaining({ predecessorUid: la.uid, successorUid: lb.uid, type: 'FS' }),
    ]);
    const lm = doc.tasks.find((t) => t.name === 'Go live')!;
    expect(lm.milestone).toBe(true);
    expect(lm.finish?.slice(0, 10)).toBe('2026-02-10');
    // GUIDs written back to OvoTask
    expect(
      server.tasks.get(a.id)!.fieldValues.find((f) => f.fieldId === ctx.guidFieldId)?.value,
    ).toBe(la.guid);
    // Re-import: all same, no duplicates.
    const again = buildPreview(plan.doc, null, await client.tasksOfProject('p-1'), ctx, 'import');
    expect(
      again.items
        .filter((i) => i.status === 'changed')
        .map((i) => [
          i.local?.title,
          i.changedFields,
          i.local?.start,
          i.remote?.start,
          i.local?.finish,
          i.remote?.finish,
        ]),
    ).toEqual([]);
    expect(again.counts).toEqual({ new: 0, changed: 0, deleted: 0, same: 4 });
  });

  it('reports remote changes and lets the local side win per item', async () => {
    const { server, client, ctx } = await setup();
    const plan = makePlan();
    await applyPreview(plan, buildPreview(plan.doc, null, [], ctx, 'export'), client, ctx, [], {
      uuid,
    });
    const design = [...server.tasks.values()].find((t) => t.title === 'Design')!;
    design.title = 'Renamed in OvoTask';
    const build = [...server.tasks.values()].find((t) => t.title === 'Build')!;
    build.completed = true;
    const remote = await client.tasksOfProject('p-1');
    const preview = buildPreview(plan.doc, null, remote, ctx, 'import');
    expect(preview.counts.changed).toBe(2);
    for (const it of preview.items) if (it.remoteId === build.id) it.side = 'local'; // plan wins for Build
    const res = await applyPreview(plan, preview, client, ctx, remote, { uuid });
    expect(res.errors).toEqual([]);
    expect(plan.doc.tasks.find((t) => t.name === 'Renamed in OvoTask')).toBeTruthy();
    expect(plan.doc.tasks.find((t) => t.name === 'Build')!.percentComplete).toBe(0);
    expect(server.tasks.get(build.id)!.completed).toBe(false);
  });

  it('flags tasks deleted in OvoTask', async () => {
    const { server, client, ctx } = await setup();
    const plan = makePlan();
    await applyPreview(plan, buildPreview(plan.doc, null, [], ctx, 'export'), client, ctx, [], {
      uuid,
    });
    const design = [...server.tasks.values()].find((t) => t.title === 'Design')!;
    server.tasks.delete(design.id);
    const remote = await client.tasksOfProject('p-1');
    const preview = buildPreview(plan.doc, null, remote, ctx, 'import');
    expect(preview.counts.deleted).toBe(1);
    const res = await applyPreview(plan, preview, client, ctx, remote, { uuid });
    expect(res.deleted.local).toBe(1);
    expect(plan.doc.tasks.some((t) => t.name === 'Design')).toBe(false);
  });
});

describe('client', () => {
  it('follows pagination and sends bearer auth', async () => {
    const server = new FakeOvoTask();
    for (let i = 0; i < 1200; i++) server.addTask({ title: `T${i}` });
    const client = new OvoTaskClient(
      { baseUrl: 'http://fake/', token: 'ovk_x', orgId: 'org-1' },
      server.fetch,
    );
    const tasks = await client.tasksOfProject('p-1');
    expect(tasks).toHaveLength(1200);
    expect(server.calls.filter((c) => c.path === '/orgs/org-1/tasks').length).toBe(3);
  });
});
