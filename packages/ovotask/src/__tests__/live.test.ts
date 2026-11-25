import { DocumentSession, emptyProjectDocument, setProjectStart } from '@ovoproject/core';
import { describe, expect, it } from 'vitest';
import { OvoTaskClient } from '../client.js';
import { buildPreview } from '../diff.js';
import type { MappingContext } from '../mapping.js';
import { applyPreview, lookupRemoteFields } from '../sync.js';

/**
 * Opt-in round trip against a running OvoTask development server (never production):
 *   OVOTASK_LIVE=http://localhost:4000 OVOTASK_EMAIL=… OVOTASK_PASSWORD=… OVOTASK_PROJECT=<name> pnpm --filter @ovoproject/ovotask test
 * Imports the project into an empty plan and expects a second preview to report no differences.
 */
const live = process.env.OVOTASK_LIVE;

describe.skipIf(!live)('live OvoTask dev server', () => {
  it('import is idempotent', async () => {
    const { accessToken } = await OvoTaskClient.login(
      live!,
      process.env.OVOTASK_EMAIL ?? 'anna@demo.lv',
      process.env.OVOTASK_PASSWORD ?? 'demo-parole-123',
    );
    const probe = new OvoTaskClient({ baseUrl: live!, token: accessToken, orgId: '-' });
    const org = (await probe.orgs())[0]!;
    const client = new OvoTaskClient({ baseUrl: live!, token: accessToken, orgId: org.id });
    const projects = await client.projects();
    const project =
      projects.find((p) => p.name === (process.env.OVOTASK_PROJECT ?? 'Mājaslapas pārbūve')) ??
      projects[0]!;
    const fields = await lookupRemoteFields(client);
    const ctx: MappingContext = {
      users: await client.users(),
      percentFieldId: fields.percentFieldId,
      guidFieldId: fields.guidFieldId,
      projectId: project.id,
    };
    const remote = await client.tasksOfProject(project.id);
    const plan = new DocumentSession(emptyProjectDocument());
    plan.update('start', (d) => {
      setProjectStart('2026-11-02T08:00:00')(d);
    });
    const first = buildPreview(plan.doc, null, remote, ctx, 'import');
    expect(first.counts.new).toBe(remote.length);
    // Read-only client: GUID write-back off, so nothing is written to the server.
    const res = await applyPreview(plan, first, client, ctx, remote, { writeBackGuids: false });
    expect(res.errors).toEqual([]);
    const again = buildPreview(
      plan.doc,
      null,
      await client.tasksOfProject(project.id),
      ctx,
      'import',
    );
    const changed = again.items
      .filter((i) => i.status !== 'same')
      .map((i) => ({
        title: i.local?.title ?? i.remote?.title,
        status: i.status,
        fields: i.changedFields,
        local: i.changedFields.map((f) => i.local?.[f]),
        remote: i.changedFields.map((f) => i.remote?.[f]),
      }));
    expect(changed).toEqual([]);
  });
});
