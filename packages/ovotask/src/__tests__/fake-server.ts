import type { OtCustomField, OtDependency, OtTask, OtUser } from '../types.js';
import type { FetchLike } from '../client.js';

/** Minimal in-memory OvoTask API used by the tests. */
export class FakeOvoTask {
  users: OtUser[] = [
    { id: 'u-anna', name: 'Anna Bērziņa', email: 'anna@demo.lv' },
    { id: 'u-janis', name: 'Jānis Ozols', email: 'janis@demo.lv' },
  ];
  fields: OtCustomField[] = [];
  tasks = new Map<string, OtTask>();
  deps = new Map<string, OtDependency>();
  calls: { method: string; path: string; body: unknown }[] = [];
  private seq = 1;

  addTask(partial: Partial<OtTask> & { title: string }): OtTask {
    const id = partial.id ?? `t-${this.seq++}`;
    const t: OtTask = {
      id,
      number: this.seq,
      title: partial.title,
      startAt: partial.startAt ?? null,
      dueAt: partial.dueAt ?? null,
      dueHasTime: false,
      completed: partial.completed ?? false,
      completedAt: null,
      kind: partial.kind ?? 'task',
      priority: 'none',
      parentTaskId: partial.parentTaskId ?? null,
      rootTaskId: null,
      assignee: partial.assignee ?? null,
      collaborators: partial.collaborators ?? [],
      description: partial.description ?? null,
      fieldValues: partial.fieldValues ?? [],
      projects: partial.projects ?? [{ projectId: 'p-1', sectionId: null }],
      version: 1,
      updatedAt: '2026-11-25T10:00:00.000Z',
      subtaskCount: 0,
    };
    this.tasks.set(id, t);
    return t;
  }

  private withDeps(t: OtTask): OtTask {
    const all = [...this.deps.values()];
    return {
      ...t,
      subtaskCount: [...this.tasks.values()].filter((x) => x.parentTaskId === t.id).length,
      dependencies: {
        blockedBy: all.filter((d) => d.blockedTaskId === t.id),
        blocking: all.filter((d) => d.blockerTaskId === t.id),
      },
    };
  }

  fetch: FetchLike = async (input, init) => {
    const url = new URL(input);
    const method = (init?.method ?? 'GET').toUpperCase();
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    const path = url.pathname.replace(/^\/api\/v1/, '');
    this.calls.push({ method, path, body });
    const json = (status: number, data: unknown) =>
      new Response(data === undefined ? null : JSON.stringify(data), {
        status,
        headers: { 'content-type': 'application/json' },
      });
    const auth = init?.headers as Record<string, string>;
    if (!auth?.authorization?.startsWith('Bearer '))
      return json(401, { code: 'unauthorized', title: 'Unauthorized' });
    let m: RegExpMatchArray | null;
    if (path === '/me') return json(200, this.users[0]);
    if (path === '/me/orgs')
      return json(200, [{ id: 'org-1', name: 'Demo', slug: 'demo', myRole: 'owner' }]);
    if (path === '/orgs/org-1/teams') return json(200, [{ id: 'team-1', name: 'Team' }]);
    if (path === '/orgs/org-1/projects' && method === 'GET')
      return json(200, {
        data: [{ id: 'p-1', name: 'Plan', teamId: 'team-1', archived: false, isTemplate: false }],
        nextCursor: null,
      });
    if (path === '/orgs/org-1/users') return json(200, { data: this.users, nextCursor: null });
    if (path === '/orgs/org-1/custom-fields' && method === 'GET') return json(200, this.fields);
    if (path === '/orgs/org-1/custom-fields' && method === 'POST') {
      const f: OtCustomField = {
        id: `f-${this.seq++}`,
        name: body.name,
        type: body.type,
        isGlobal: true,
      };
      this.fields.push(f);
      return json(201, f);
    }
    if ((m = path.match(/^\/orgs\/org-1\/projects\/([^/]+)\/custom-fields$/)))
      return json(201, { projectId: m[1], fieldId: body.fieldId });
    if (path === '/orgs/org-1/tasks' && method === 'GET') {
      const projectId = url.searchParams.get('projectId');
      const limit = Number(url.searchParams.get('limit') ?? 50);
      const cursor = Number(url.searchParams.get('cursor') ?? 0);
      const all = [...this.tasks.values()]
        .filter((t) => !t.parentTaskId && t.projects.some((p) => p.projectId === projectId))
        .map((t) => this.withDeps(t));
      const page = all.slice(cursor, cursor + limit);
      return json(200, {
        data: page,
        nextCursor: cursor + limit < all.length ? String(cursor + limit) : null,
      });
    }
    if (path === '/orgs/org-1/tasks' && method === 'POST') {
      const assignee = this.users.find((u) => u.id === body.assigneeId) ?? null;
      const t = this.addTask({
        title: body.title,
        startAt: body.startAt ?? null,
        dueAt: body.dueAt ?? null,
        kind: body.kind,
        parentTaskId: body.parentTaskId ?? null,
        assignee,
        collaborators: this.users.filter((u) => (body.collaboratorIds ?? []).includes(u.id)),
        description: body.description ?? null,
        projects: body.projects ?? [{ projectId: 'p-1', sectionId: null }],
      });
      return json(201, this.withDeps(t));
    }
    if ((m = path.match(/^\/orgs\/org-1\/tasks\/([^/]+)$/))) {
      const t = this.tasks.get(m[1]!);
      if (!t) return json(404, { code: 'not_found', title: 'Not found' });
      if (method === 'GET') return json(200, this.withDeps(t));
      if (method === 'DELETE') {
        this.tasks.delete(t.id);
        return json(204, undefined);
      }
      if (method === 'PATCH') {
        const ifMatch = auth['if-match'];
        if (ifMatch !== undefined && Number(ifMatch) !== t.version)
          return json(409, { code: 'version_conflict', title: 'Conflict' });
        if ('assigneeId' in body)
          body.assignee = this.users.find((u) => u.id === body.assigneeId) ?? null;
        delete body.assigneeId;
        Object.assign(t, body, { version: t.version + 1 });
        return json(200, this.withDeps(t));
      }
    }
    if ((m = path.match(/^\/orgs\/org-1\/tasks\/([^/]+)\/subtasks$/)))
      return json(
        200,
        [...this.tasks.values()].filter((t) => t.parentTaskId === m![1]),
      );
    if ((m = path.match(/^\/orgs\/org-1\/tasks\/([^/]+)\/(complete|reopen)$/))) {
      const t = this.tasks.get(m[1]!)!;
      t.completed = m[2] === 'complete';
      return json(200, this.withDeps(t));
    }
    if ((m = path.match(/^\/orgs\/org-1\/tasks\/([^/]+)\/custom-fields\/([^/]+)$/))) {
      const t = this.tasks.get(m[1]!)!;
      const f = this.fields.find((x) => x.id === m![2]);
      t.fieldValues = t.fieldValues
        .filter((v) => v.fieldId !== m![2])
        .concat([{ fieldId: m[2]!, type: f?.type ?? 'text', value: body.value }]);
      return json(200, t.fieldValues);
    }
    if ((m = path.match(/^\/orgs\/org-1\/tasks\/([^/]+)\/dependencies$/))) {
      if (method === 'GET') return json(200, this.withDeps(this.tasks.get(m[1]!)!).dependencies);
      const d: OtDependency = {
        id: `d-${this.seq++}`,
        blockerTaskId: body.blockerTaskId,
        blockedTaskId: body.blockedTaskId,
        lagDays: body.lagDays ?? 0,
        type: 'finish_to_start',
      };
      this.deps.set(d.id, d);
      return json(201, d);
    }
    if ((m = path.match(/^\/orgs\/org-1\/tasks\/([^/]+)\/dependencies\/([^/]+)$/))) {
      this.deps.delete(m[2]!);
      return json(204, undefined);
    }
    return json(404, { code: 'not_found', title: `no route ${method} ${path}` });
  };
}
