import {
  OvoTaskApiError,
  type OtCreateTask,
  type OtCustomField,
  type OtDependency,
  type OtOrg,
  type OtProject,
  type OtSection,
  type OtTask,
  type OtTeam,
  type OtUpdateTask,
  type OtUser,
  type OvoTaskConfig,
} from './types.js';

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Thin client over OvoTask's public REST API: bearer auth, cursor pagination, RFC 7807 errors,
 * `If-Match` optimistic concurrency and polite retries on 429.
 */
export class OvoTaskClient {
  constructor(
    readonly config: OvoTaskConfig,
    private readonly fetchImpl: FetchLike = (input, init) => fetch(input, init),
  ) {}

  private url(path: string): string {
    return `${this.config.baseUrl.replace(/\/+$/, '')}/api/v1${path}`;
  }

  private get org(): string {
    return `/orgs/${encodeURIComponent(this.config.orgId)}`;
  }

  async request<T>(
    method: string,
    path: string,
    body?: unknown,
    headers: Record<string, string> = {},
  ): Promise<T> {
    for (let attempt = 0; attempt < 4; attempt++) {
      const res = await this.fetchImpl(this.url(path), {
        method,
        headers: {
          authorization: `Bearer ${this.config.token}`,
          accept: 'application/json',
          ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
          ...headers,
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      if (res.status === 429 && attempt < 3) {
        const retry = Number(res.headers.get('retry-after') ?? '1');
        await sleep(Math.min(10_000, (Number.isFinite(retry) ? retry : 1) * 1000));
        continue;
      }
      if (res.status === 204) return undefined as T;
      const text = await res.text();
      let json: unknown = null;
      try {
        json = text ? JSON.parse(text) : null;
      } catch {
        json = null;
      }
      if (!res.ok) {
        const problem = (json ?? {}) as {
          code?: string;
          title?: string;
          detail?: string;
          message?: string;
        };
        throw new OvoTaskApiError(
          res.status,
          problem.code ?? `http_${res.status}`,
          problem.detail ?? problem.message ?? problem.title ?? res.statusText,
        );
      }
      return json as T;
    }
    throw new OvoTaskApiError(429, 'rate_limited', 'rate limited');
  }

  /** Follow `nextCursor` until exhausted. */
  private async paginate<T>(
    path: string,
    query: Record<string, string | number | undefined>,
  ): Promise<T[]> {
    const out: T[] = [];
    let cursor: string | null = null;
    for (let guard = 0; guard < 1000; guard++) {
      const q = new URLSearchParams();
      for (const [k, v] of Object.entries(query)) if (v !== undefined) q.set(k, String(v));
      q.set('limit', '500');
      if (cursor) q.set('cursor', cursor);
      const page: { data: T[]; nextCursor: string | null } = await this.request(
        'GET',
        `${path}?${q.toString()}`,
      );
      out.push(...page.data);
      cursor = page.nextCursor;
      if (!cursor) break;
    }
    return out;
  }

  me(): Promise<OtUser> {
    return this.request('GET', '/me');
  }

  orgs(): Promise<OtOrg[]> {
    return this.request('GET', '/me/orgs');
  }

  teams(): Promise<OtTeam[]> {
    return this.request('GET', `${this.org}/teams`);
  }

  projects(): Promise<OtProject[]> {
    return this.paginate<OtProject>(`${this.org}/projects`, { archived: 'false' });
  }

  createProject(name: string, teamId: string): Promise<OtProject> {
    return this.request('POST', `${this.org}/projects`, { name, teamId });
  }

  sections(projectId: string): Promise<OtSection[]> {
    return this.request('GET', `${this.org}/projects/${projectId}/sections`);
  }

  users(): Promise<OtUser[]> {
    return this.paginate<OtUser>(`${this.org}/users`, {});
  }

  /** All tasks of a project including subtasks, with dependencies and descriptions. */
  async tasksOfProject(projectId: string): Promise<OtTask[]> {
    const top = await this.paginate<OtTask>(`${this.org}/tasks`, {
      projectId,
      include: 'dependencies,description',
    });
    // Subtasks are not in project lists; fetch them per task that has any.
    const out = [...top];
    const seen = new Set(top.map((t) => t.id));
    const queue = top.filter((t) => (t as OtTask & { subtaskCount?: number }).subtaskCount);
    while (queue.length) {
      const parent = queue.shift()!;
      const subs: OtTask[] = await this.request('GET', `${this.org}/tasks/${parent.id}/subtasks`);
      for (const s of subs) {
        if (seen.has(s.id)) continue;
        seen.add(s.id);
        const full: OtTask = await this.request('GET', `${this.org}/tasks/${s.id}`);
        out.push(full);
        if ((full as OtTask & { subtaskCount?: number }).subtaskCount) queue.push(full);
      }
    }
    return out;
  }

  task(id: string): Promise<OtTask> {
    return this.request('GET', `${this.org}/tasks/${id}`);
  }

  createTask(body: OtCreateTask): Promise<OtTask> {
    return this.request('POST', `${this.org}/tasks`, body);
  }

  updateTask(id: string, body: OtUpdateTask, version?: number): Promise<OtTask> {
    return this.request(
      'PATCH',
      `${this.org}/tasks/${id}`,
      body,
      version !== undefined ? { 'if-match': String(version) } : {},
    );
  }

  deleteTask(id: string): Promise<void> {
    return this.request('DELETE', `${this.org}/tasks/${id}`);
  }

  completeTask(id: string, completed: boolean): Promise<OtTask> {
    return this.request('POST', `${this.org}/tasks/${id}/${completed ? 'complete' : 'reopen'}`, {});
  }

  dependencies(taskId: string): Promise<{ blockedBy: OtDependency[]; blocking: OtDependency[] }> {
    return this.request('GET', `${this.org}/tasks/${taskId}/dependencies`);
  }

  createDependency(
    blockerTaskId: string,
    blockedTaskId: string,
    lagDays = 0,
  ): Promise<OtDependency> {
    return this.request('POST', `${this.org}/tasks/${blockedTaskId}/dependencies`, {
      blockerTaskId,
      blockedTaskId,
      lagDays,
      type: 'finish_to_start',
    });
  }

  deleteDependency(taskId: string, depId: string): Promise<void> {
    return this.request('DELETE', `${this.org}/tasks/${taskId}/dependencies/${depId}`);
  }

  customFields(): Promise<OtCustomField[]> {
    return this.request('GET', `${this.org}/custom-fields`);
  }

  createCustomField(
    name: string,
    type: OtCustomField['type'],
    description = '',
  ): Promise<OtCustomField> {
    return this.request('POST', `${this.org}/custom-fields`, {
      name,
      type,
      isGlobal: true,
      description,
    });
  }

  attachFieldToProject(
    projectId: string,
    fieldId: string,
    visibleInList = false,
  ): Promise<unknown> {
    return this.request('POST', `${this.org}/projects/${projectId}/custom-fields`, {
      fieldId,
      visibleInList,
    });
  }

  setFieldValue(
    taskId: string,
    fieldId: string,
    value: string | number | boolean | string[] | null,
  ): Promise<unknown> {
    return this.request('PUT', `${this.org}/tasks/${taskId}/custom-fields/${fieldId}`, { value });
  }

  addCollaborators(taskId: string, userIds: string[]): Promise<unknown> {
    return this.request('POST', `${this.org}/tasks/${taskId}/collaborators`, { userIds });
  }

  /** Session login (development servers): returns a JWT usable as `token`. */
  static async login(
    baseUrl: string,
    email: string,
    password: string,
    fetchImpl: FetchLike = (i, o) => fetch(i, o),
  ): Promise<{ accessToken: string; user: OtUser }> {
    const res = await fetchImpl(`${baseUrl.replace(/\/+$/, '')}/api/v1/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email, password, platform: 'web' }),
    });
    if (!res.ok) throw new OvoTaskApiError(res.status, 'login_failed', res.statusText);
    return (await res.json()) as { accessToken: string; user: OtUser };
  }
}
