import * as Dialog from '@radix-ui/react-dialog';
import {
  applyPreview,
  buildPreview,
  ensureRemoteFields,
  lookupRemoteFields,
  type ItemStatus,
  type MappingContext,
  type OtProject,
  type OtTask,
  type OtTeam,
  type Preview,
  type PreviewItem,
  type Side,
  type SyncProgress,
  type SyncResult,
} from '@ovoproject/ovotask';
import { AlertTriangle } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { selectedUids } from '@/app/actions';
import { newProject } from '@/app/files';
import { makeClient, readOvoTaskSettings, writeOvoTaskSettings } from '@/app/ovotask';
import { session, useUi } from '@/app/store';
import { cn } from '@/lib/cn';
import { Button } from '@/ui/button';

export type SyncMode = 'import' | 'export' | 'exportSelection';
type ImportTarget = 'new' | 'top' | 'under';

const input = 'h-8 w-full rounded-md border border-border bg-surface px-2 text-sm';
const NEW_PROJECT = '__new__';

const STATUS_CLASS: Record<ItemStatus, string> = {
  new: 'bg-success/15 text-success',
  changed: 'bg-warning/15 text-warning',
  deleted: 'bg-danger/15 text-danger',
  same: 'bg-surface-2 text-fg-muted',
};

/**
 * Import/export wizard: pick the OvoTask project (and where imported tasks go), review the
 * preview with a winner per item, then apply with progress.
 */
export const SyncDialog = ({
  mode,
  open,
  onOpenChange,
}: {
  mode: SyncMode;
  open: boolean;
  onOpenChange: (o: boolean) => void;
}) => {
  const { t } = useTranslation('ovotask');
  const ui = useUi();
  const settings = readOvoTaskSettings();
  const [projects, setProjects] = useState<OtProject[] | null>(null);
  const [teams, setTeams] = useState<OtTeam[]>([]);
  const [projectId, setProjectId] = useState('');
  const [newName, setNewName] = useState('');
  const [teamId, setTeamId] = useState('');
  const [target, setTarget] = useState<ImportTarget>('top');
  const [writeBack, setWriteBack] = useState(true);
  const [step, setStep] = useState<'setup' | 'preview' | 'applying' | 'done'>('setup');
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [remote, setRemote] = useState<OtTask[]>([]);
  const [ctx, setCtx] = useState<MappingContext | null>(null);
  const [showSame, setShowSame] = useState(false);
  const [progress, setProgress] = useState<SyncProgress | null>(null);
  const [result, setResult] = useState<SyncResult | null>(null);
  const [, bump] = useState(0);

  const selection = useMemo(
    () => (mode === 'exportSelection' ? selectedUids() : null),
    [mode, ui.selectedUids, ui.selectedUid],
  ); // eslint-disable-line react-hooks/exhaustive-deps
  const selectedTask =
    ui.selectedUid !== null ? session.doc.tasks.find((x) => x.uid === ui.selectedUid) : undefined;
  const title =
    mode === 'import'
      ? t('sync.importTitle')
      : mode === 'export'
        ? t('sync.exportTitle')
        : t('sync.exportSelectionTitle');

  useEffect(() => {
    if (!open) return;
    setStep('setup');
    setPreview(null);
    setResult(null);
    setError(null);
    setProjects(null);
    setTarget(
      ui.hasProject ? (selectedTask && selectedTask.outlineLevel > 0 ? 'under' : 'top') : 'new',
    );
    if (!settings) return;
    const client = makeClient(settings);
    let cancelled = false;
    void (async () => {
      try {
        const [ps, ts] = await Promise.all([
          client.projects(),
          mode === 'import' ? Promise.resolve([] as OtTeam[]) : client.teams(),
        ]);
        if (cancelled) return;
        setProjects(ps);
        setTeams(ts);
        setTeamId(ts[0]?.id ?? '');
        const last =
          settings.lastProjectId && ps.some((p) => p.id === settings.lastProjectId)
            ? settings.lastProjectId
            : (ps[0]?.id ?? (mode === 'import' ? '' : NEW_PROJECT));
        setProjectId(last);
        setNewName(session.doc.project.title ?? session.doc.project.name ?? '');
      } catch (e) {
        if (!cancelled) setError((e as Error).message);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  const loadPreview = async () => {
    if (!settings) return;
    setBusy(t('sync.loadingPreview'));
    setError(null);
    try {
      const client = makeClient(settings);
      let pid = projectId;
      if (mode !== 'import' && pid === NEW_PROJECT) {
        const created = await client.createProject(
          newName.trim() || t('common:app.untitled'),
          teamId,
        );
        pid = created.id;
        setProjects((ps) => [...(ps ?? []), created]);
        setProjectId(pid);
      }
      // Importing with GUID write-back needs the OvoTask-side fields too; a read-only import never creates anything.
      const fields =
        mode === 'import' && !writeBack
          ? await lookupRemoteFields(client)
          : await ensureRemoteFields(client, pid);
      const [users, tasks] = await Promise.all([client.users(), client.tasksOfProject(pid)]);
      const c: MappingContext = {
        users,
        percentFieldId: fields.percentFieldId,
        guidFieldId: fields.guidFieldId,
        projectId: pid,
      };
      if (mode === 'import' && target === 'new') newProject();
      const doc = session.doc;
      const localUids =
        mode === 'exportSelection'
          ? selection
          : mode === 'import' && target !== 'new'
            ? null
            : null;
      const p = buildPreview(doc, localUids, tasks, c, mode === 'import' ? 'import' : 'export');
      setCtx(c);
      setRemote(tasks);
      setPreview(p);
      setStep('preview');
      writeOvoTaskSettings({ ...settings, lastProjectId: pid });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const apply = async () => {
    if (!settings || !preview || !ctx) return;
    setStep('applying');
    setError(null);
    try {
      const client = makeClient(settings);
      const r = await applyPreview(session, preview, client, ctx, remote, {
        importUnderUid:
          mode === 'import' && target === 'under' && selectedTask ? selectedTask.uid : null,
        writeBackGuids: mode === 'import' ? writeBack : true,
        onProgress: setProgress,
      });
      setResult(r);
      setStep('done');
      toast.success(
        t('sync.done', {
          createdRemote: r.created.remote,
          updatedRemote: r.updated.remote,
          createdLocal: r.created.local,
          updatedLocal: r.updated.local,
          links: r.links.created + r.links.removed,
        }),
      );
      if (r.errors.length) toast.error(t('sync.doneWithErrors', { count: r.errors.length }));
    } catch (e) {
      setError((e as Error).message);
      setStep('preview');
    }
  };

  const setSide = (item: PreviewItem, side: Side) => {
    item.side = side;
    bump((n) => n + 1);
  };
  const setAll = (side: Side) => {
    for (const it of preview?.items ?? []) if (it.status !== 'same') it.side = side;
    bump((n) => n + 1);
  };

  const visible = (preview?.items ?? []).filter((it) => showSame || it.status !== 'same');
  const actionable = (preview?.items ?? []).filter(
    (it) => it.status !== 'same' && it.side !== 'skip',
  ).length;

  const fieldText = (v: unknown): string =>
    v === null || v === undefined || v === ''
      ? t('sync.empty')
      : typeof v === 'boolean'
        ? v
          ? '✓'
          : '—'
        : String(v);
  const itemName = (it: PreviewItem) => it.local?.title || it.remote?.title || it.key;
  const itemNote = (it: PreviewItem): string => {
    if (it.status === 'new')
      return it.localUid !== null ? t('sync.onlyInPlan') : t('sync.onlyInOvoTask');
    if (it.status === 'deleted')
      return it.localUid !== null ? t('sync.deletedInOvoTask') : t('sync.deletedInPlan');
    return it.changedFields
      .map((f) =>
        t('sync.diff', {
          field: t(`sync.field.${f}`),
          local: fieldText(it.local?.[f]),
          remote: fieldText(it.remote?.[f]),
        }),
      )
      .join(' · ');
  };

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-black/40" />
        <Dialog.Content className="fixed left-1/2 top-1/2 z-50 flex max-h-[88vh] w-[860px] max-w-[96vw] -translate-x-1/2 -translate-y-1/2 flex-col rounded-lg border bg-surface p-5 shadow-panel">
          <Dialog.Title className="text-base font-semibold">{title}</Dialog.Title>
          <Dialog.Description className="mt-1 text-sm text-fg-muted">
            {settings
              ? t('connect.connectedAs', { server: settings.baseUrl, name: settings.userName })
              : t('connect.notConnected')}
          </Dialog.Description>

          {step === 'setup' && settings ? (
            <div className="mt-4 flex flex-col gap-3">
              {mode === 'exportSelection' && !selection?.length ? (
                <p className="text-sm text-warning">{t('sync.selectionEmpty')}</p>
              ) : null}
              <label className="flex flex-col gap-1 text-sm">
                <span className="text-fg-muted">{t('sync.project')}</span>
                {projects === null ? (
                  <span className="text-fg-muted">{t('sync.loadingProjects')}</span>
                ) : (
                  <select
                    className={input}
                    value={projectId}
                    onChange={(e) => setProjectId(e.target.value)}
                  >
                    {projects.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                    {mode !== 'import' ? (
                      <option value={NEW_PROJECT}>{t('sync.newProject')}</option>
                    ) : null}
                  </select>
                )}
                {projects && !projects.length && mode === 'import' ? (
                  <span className="text-fg-muted">{t('sync.noProjects')}</span>
                ) : null}
              </label>
              {mode !== 'import' && projectId === NEW_PROJECT ? (
                <div className="grid grid-cols-2 gap-3">
                  <label className="flex flex-col gap-1 text-sm">
                    <span className="text-fg-muted">{t('sync.newProjectName')}</span>
                    <input
                      className={input}
                      value={newName}
                      onChange={(e) => setNewName(e.target.value)}
                    />
                  </label>
                  <label className="flex flex-col gap-1 text-sm">
                    <span className="text-fg-muted">{t('sync.team')}</span>
                    <select
                      className={input}
                      value={teamId}
                      onChange={(e) => setTeamId(e.target.value)}
                    >
                      {teams.map((x) => (
                        <option key={x.id} value={x.id}>
                          {x.name}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
              ) : null}
              {mode === 'import' ? (
                <fieldset className="flex flex-col gap-1 text-sm">
                  <legend className="text-fg-muted">{t('sync.target')}</legend>
                  <label className="flex items-center gap-2">
                    <input
                      type="radio"
                      name="import-target"
                      checked={target === 'new'}
                      onChange={() => setTarget('new')}
                    />
                    {t('sync.targetNew')}
                  </label>
                  <label className={cn('flex items-center gap-2', !ui.hasProject && 'opacity-50')}>
                    <input
                      type="radio"
                      name="import-target"
                      disabled={!ui.hasProject}
                      checked={target === 'top'}
                      onChange={() => setTarget('top')}
                    />
                    {t('sync.targetTop')}
                  </label>
                  <label
                    className={cn(
                      'flex items-center gap-2',
                      !(selectedTask && selectedTask.outlineLevel > 0) && 'opacity-50',
                    )}
                  >
                    <input
                      type="radio"
                      name="import-target"
                      disabled={!(selectedTask && selectedTask.outlineLevel > 0)}
                      checked={target === 'under'}
                      onChange={() => setTarget('under')}
                    />
                    {t('sync.targetUnder', { name: selectedTask?.name ?? '' })}
                  </label>
                  <label className="mt-2 flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={writeBack}
                      onChange={(e) => setWriteBack(e.target.checked)}
                    />
                    {t('sync.writeBackGuids')}
                  </label>
                </fieldset>
              ) : null}
              <p className="text-xs text-fg-muted">{t('sync.linkNote')}</p>
            </div>
          ) : null}

          {step !== 'setup' && preview ? (
            <div className="mt-4 flex min-h-0 flex-1 flex-col gap-2">
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <span>{t('sync.summary', preview.counts)}</span>
                <span className="mx-1 h-4 w-px bg-border" />
                <Button
                  size="sm"
                  variant="outline"
                  disabled={step !== 'preview'}
                  onClick={() => setAll('local')}
                >
                  {t('sync.allLocal')}
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={step !== 'preview'}
                  onClick={() => setAll('remote')}
                >
                  {t('sync.allRemote')}
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={step !== 'preview'}
                  onClick={() => setAll('skip')}
                >
                  {t('sync.allSkip')}
                </Button>
                <label className="ml-auto flex items-center gap-1 text-xs">
                  <input
                    type="checkbox"
                    checked={showSame}
                    onChange={(e) => setShowSame(e.target.checked)}
                  />
                  {t('sync.showSame')}
                </label>
              </div>
              {preview.items.every((it) => it.status === 'same') ? (
                <p className="text-sm text-fg-muted">{t('sync.nothing')}</p>
              ) : null}
              <div className="min-h-0 flex-1 overflow-auto rounded-md border">
                <table className="w-full border-collapse text-sm">
                  <thead className="sticky top-0 bg-surface-2 text-left text-xs text-fg-muted">
                    <tr>
                      <th className="px-2 py-1">{t('sync.columns.status')}</th>
                      <th className="px-2 py-1">{t('sync.columns.task')}</th>
                      <th className="px-2 py-1">{t('sync.columns.changes')}</th>
                      <th className="px-2 py-1">{t('sync.columns.winner')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {visible.map((it) => (
                      <tr key={it.key} className="border-t align-top">
                        <td className="px-2 py-1">
                          <span
                            className={cn('rounded px-1.5 py-0.5 text-xs', STATUS_CLASS[it.status])}
                          >
                            {t(`sync.status.${it.status}`)}
                          </span>
                        </td>
                        <td className="px-2 py-1">
                          <div className="flex items-center gap-1">
                            {it.warnings.length ? (
                              <AlertTriangle className="h-3.5 w-3.5 text-warning" aria-hidden />
                            ) : null}
                            <span className="font-medium">{itemName(it)}</span>
                          </div>
                          {it.warnings.map((w, i) => (
                            <div key={i} className="text-xs text-warning">
                              {t(`sync.${w.key}`, w.params)}
                            </div>
                          ))}
                        </td>
                        <td className="px-2 py-1 text-xs text-fg-muted">{itemNote(it)}</td>
                        <td className="px-2 py-1">
                          {it.status === 'same' ? null : (
                            <div
                              className="flex gap-1"
                              role="radiogroup"
                              aria-label={t('sync.columns.winner')}
                            >
                              {(['local', 'remote', 'skip'] as Side[]).map((side) => (
                                <button
                                  key={side}
                                  type="button"
                                  role="radio"
                                  aria-checked={it.side === side}
                                  disabled={step !== 'preview'}
                                  onClick={() => setSide(it, side)}
                                  className={cn(
                                    'rounded border px-1.5 py-0.5 text-xs',
                                    it.side === side
                                      ? 'border-accent bg-accent-soft/60 text-fg'
                                      : 'border-border text-fg-muted hover:bg-surface-2',
                                  )}
                                >
                                  {t(`sync.sideShort.${side}`)}
                                </button>
                              ))}
                            </div>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {step === 'applying' && progress ? (
                <div className="text-sm text-fg-muted">
                  {t('sync.applying', { done: progress.done, total: progress.total })}
                  <div className="mt-1 h-1.5 w-full overflow-hidden rounded bg-surface-2">
                    <div
                      className="h-full bg-accent transition-all"
                      style={{
                        width: `${Math.round((progress.done / Math.max(1, progress.total)) * 100)}%`,
                      }}
                    />
                  </div>
                </div>
              ) : null}
              {result?.errors.length ? (
                <div className="max-h-28 overflow-auto rounded-md border border-danger/40 p-2 text-xs">
                  <div className="font-medium text-danger">{t('sync.errors')}</div>
                  {result.errors.map((e, i) => (
                    <div key={i}>
                      {e.key}: {e.message}
                    </div>
                  ))}
                </div>
              ) : null}
            </div>
          ) : null}

          {error ? <p className="mt-3 text-sm text-danger">{error}</p> : null}
          {busy ? <p className="mt-3 text-sm text-fg-muted">{busy}</p> : null}

          <div className="mt-5 flex justify-end gap-2">
            <Dialog.Close asChild>
              <Button variant="outline">
                {step === 'done' ? t('common:action.close') : t('common:action.cancel')}
              </Button>
            </Dialog.Close>
            {step === 'setup' ? (
              <Button
                variant="primary"
                disabled={
                  !settings ||
                  !!busy ||
                  !projectId ||
                  (mode === 'exportSelection' && !selection?.length) ||
                  (projectId === NEW_PROJECT && !teamId)
                }
                onClick={() => void loadPreview()}
              >
                {t('sync.preview')}
              </Button>
            ) : null}
            {step === 'preview' ? (
              <Button variant="primary" disabled={!actionable} onClick={() => void apply()}>
                {t('sync.apply')}
              </Button>
            ) : null}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
};
