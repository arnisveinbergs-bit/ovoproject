import * as Dialog from '@radix-ui/react-dialog';
import { allCustomFieldKeys, BUILTIN_TASK_FIELDS, clearBaseline, fieldDef, saveBaseline, setCustomFieldAlias, type ColumnConfig, type FilterCondition, type FilterOperator, type TaskFilter, type TaskGroup, type TaskSort } from '@ovoproject/core';
import { fmtDateTime } from '@ovoproject/shared';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { selectedUids } from '@/app/actions';
import { fieldLabel } from '@/app/field-labels';
import { session, useSession } from '@/app/store';
import { currentLocale } from '@/lib/i18n';
import { cn } from '@/lib/cn';
import { Button } from '@/ui/button';

/** Small dialogs of the table UI: column picker, field settings, filter, group, sort, baseline. */

const Shell = ({ open, onOpenChange, title, hint, children, footer, width = 520 }: { open: boolean; onOpenChange: (o: boolean) => void; title: string; hint?: string; children: ReactNode; footer: ReactNode; width?: number }) => (
  <Dialog.Root open={open} onOpenChange={onOpenChange}>
    <Dialog.Portal>
      <Dialog.Overlay className="fixed inset-0 z-40 bg-black/40" />
      <Dialog.Content className="fixed left-1/2 top-1/2 z-50 max-h-[85vh] max-w-[95vw] -translate-x-1/2 -translate-y-1/2 overflow-auto rounded-lg border bg-surface p-5 shadow-panel" style={{ width }}>
        <Dialog.Title className="text-base font-semibold">{title}</Dialog.Title>
        {hint ? <Dialog.Description className="mt-1 text-sm text-fg-muted">{hint}</Dialog.Description> : <Dialog.Description className="sr-only">{title}</Dialog.Description>}
        <div className="mt-4">{children}</div>
        <div className="mt-5 flex justify-end gap-2">{footer}</div>
      </Dialog.Content>
    </Dialog.Portal>
  </Dialog.Root>
);

const input = 'h-8 w-full rounded-md border border-border bg-surface px-2 text-sm';
const select = input;

// ---- column picker ---------------------------------------------------------------------

export const ColumnPickerDialog = ({ open, onOpenChange, onPick }: { open: boolean; onOpenChange: (o: boolean) => void; onPick: (field: string) => void }) => {
  const { t } = useTranslation();
  const { doc } = useSession();
  const [query, setQuery] = useState('');
  const q = query.trim().toLowerCase();
  const builtin = BUILTIN_TASK_FIELDS.filter((f) => f.key !== 'indicators').map((f) => f.key);
  const custom = allCustomFieldKeys();
  const match = (key: string) => !q || fieldLabel(doc, key).toLowerCase().includes(q) || key.toLowerCase().includes(q);
  const List = ({ keys }: { keys: string[] }) => (
    <div className="grid grid-cols-2 gap-1">
      {keys.filter(match).map((k) => (
        <button key={k} type="button" className="truncate rounded px-2 py-1 text-left text-sm hover:bg-surface-2" onClick={() => { onPick(k); onOpenChange(false); }} title={k}>
          {fieldLabel(doc, k)}
        </button>
      ))}
    </div>
  );
  const none = ![...builtin, ...custom].some(match);
  return (
    <Shell open={open} onOpenChange={onOpenChange} title={t('tableui:column.pickerTitle')} hint={t('tableui:column.pickerHint')} width={620} footer={<Dialog.Close asChild><Button variant="outline">{t('action.cancel')}</Button></Dialog.Close>}>
      <input className={input} placeholder={t('tableui:column.search')} aria-label={t('tableui:column.search')} value={query} onChange={(e) => setQuery(e.target.value)} />
      {none ? <p className="mt-3 text-sm text-fg-muted">{t('tableui:column.noResults')}</p> : null}
      <h3 className="mt-3 text-xs font-semibold uppercase text-fg-muted">{t('tableui:column.builtin')}</h3>
      <List keys={builtin} />
      <h3 className="mt-3 text-xs font-semibold uppercase text-fg-muted">{t('tableui:column.customFields')}</h3>
      <List keys={custom} />
    </Shell>
  );
};

// ---- field settings (alias) ------------------------------------------------------------

export const FieldSettingsDialog = ({ field, onOpenChange }: { field: string | null; onOpenChange: (o: boolean) => void }) => {
  const { t } = useTranslation();
  const { doc } = useSession();
  const [alias, setAlias] = useState('');
  useEffect(() => {
    if (field) setAlias(doc.customFields.find((f) => f.entity === 'task' && `${f.kind}${f.index}` === field)?.alias ?? '');
  }, [field, doc.customFields]);
  if (!field) return null;
  return (
    <Shell
      open={!!field}
      onOpenChange={onOpenChange}
      title={t('tableui:column.aliasTitle', { field: fieldLabel(doc, field) })}
      footer={
        <>
          <Dialog.Close asChild><Button variant="outline">{t('action.cancel')}</Button></Dialog.Close>
          <Button variant="primary" onClick={() => { session.update(t('edit.fieldAlias'), setCustomFieldAlias(field, alias.trim() || null)); onOpenChange(false); }}>{t('action.ok')}</Button>
        </>
      }
    >
      <label className="block text-sm">
        <span className="mb-1 block text-fg-muted">{t('tableui:column.alias')}</span>
        <input className={input} value={alias} onChange={(e) => setAlias(e.target.value)} />
      </label>
      <p className="mt-2 text-xs text-fg-muted">{t('tableui:column.aliasHint')}</p>
    </Shell>
  );
};

// ---- filter ----------------------------------------------------------------------------

const FILTER_FIELDS = ['name', 'duration', 'start', 'finish', 'percentComplete', 'work', 'cost', 'critical', 'milestone', 'summary', 'active', 'constraintType', 'priority', 'resources', 'predecessors', 'totalSlack', 'deadline', 'notes', 'wbs', 'outlineLevel'];
const OPS: FilterOperator[] = ['eq', 'ne', 'lt', 'le', 'gt', 'ge', 'contains', 'notContains', 'isEmpty', 'notEmpty', 'between'];

const FieldSelect = ({ value, onChange, extra = [] }: { value: string; onChange: (v: string) => void; extra?: string[] }) => {
  const { doc } = useSession();
  const keys = useMemo(() => [...FILTER_FIELDS, ...extra, ...allCustomFieldKeys()], [extra]);
  return (
    <select className={select} value={value} onChange={(e) => onChange(e.target.value)}>
      {keys.map((k) => (
        <option key={k} value={k}>
          {fieldLabel(doc, k)}
        </option>
      ))}
    </select>
  );
};

export const FilterDialog = ({ open, onOpenChange, filter, onApply }: { open: boolean; onOpenChange: (o: boolean) => void; filter: TaskFilter; onApply: (f: TaskFilter) => void }) => {
  const { t } = useTranslation();
  const { doc } = useSession();
  const [draft, setDraft] = useState<TaskFilter>(filter);
  useEffect(() => {
    if (open) setDraft(filter.preset === 'custom' ? filter : { ...filter, preset: 'custom', conditions: filter.conditions.length ? filter.conditions : [{ field: 'name', op: 'contains', value: '', value2: null, join: 'and' }] });
  }, [open, filter]);
  const setCond = (i: number, patch: Partial<FilterCondition>) => setDraft({ ...draft, conditions: draft.conditions.map((c, k) => (k === i ? { ...c, ...patch } : c)) });
  return (
    <Shell
      open={open}
      onOpenChange={onOpenChange}
      title={t('tableui:filter.customTitle')}
      width={720}
      footer={
        <>
          <Dialog.Close asChild><Button variant="outline">{t('action.cancel')}</Button></Dialog.Close>
          <Button variant="primary" onClick={() => { onApply({ ...draft, preset: 'custom' }); onOpenChange(false); }}>{t('tableui:filter.apply')}</Button>
        </>
      }
    >
      <div className="flex flex-col gap-2">
        {draft.conditions.map((c, i) => {
          const kind = fieldDef(c.field)?.kind ?? 'text';
          const needsValue = c.op !== 'isEmpty' && c.op !== 'notEmpty';
          const inputType = kind === 'date' ? 'date' : kind === 'number' || kind === 'currency' || kind === 'percent' ? 'number' : 'text';
          return (
            <div key={i} className="grid grid-cols-[70px_1fr_1fr_1fr_1fr_32px] items-center gap-2">
              {i === 0 ? <span className="text-xs text-fg-muted">{t('tableui:filter.field')}</span> : (
                <select className={select} value={c.join} onChange={(e) => setCond(i, { join: e.target.value as 'and' | 'or' })} aria-label={t('tableui:filter.and')}>
                  <option value="and">{t('tableui:filter.and')}</option>
                  <option value="or">{t('tableui:filter.or')}</option>
                </select>
              )}
              <FieldSelect value={c.field} onChange={(v) => setCond(i, { field: v, value: null, value2: null })} />
              <select className={select} value={c.op} onChange={(e) => setCond(i, { op: e.target.value as FilterOperator })} aria-label={t('tableui:filter.operator')}>
                {OPS.map((o) => (
                  <option key={o} value={o}>
                    {t(`tableui:filter.op.${o}`)}
                  </option>
                ))}
              </select>
              {needsValue ? (
                kind === 'flag' ? (
                  <select className={select} value={c.value === true ? '1' : '0'} onChange={(e) => setCond(i, { value: e.target.value === '1' })} aria-label={t('tableui:filter.value')}>
                    <option value="1">{t('tableui:field.yes')}</option>
                    <option value="0">{t('tableui:field.no')}</option>
                  </select>
                ) : kind === 'duration' ? (
                  <input className={input} type="number" placeholder={t('tasks:column.duration')} aria-label={t('tableui:filter.value')} value={typeof c.value === 'number' ? c.value / doc.project.minutesPerDay : ''} onChange={(e) => setCond(i, { value: e.target.value === '' ? null : Number(e.target.value) * doc.project.minutesPerDay })} />
                ) : (
                  <input className={input} type={inputType} aria-label={t('tableui:filter.value')} value={c.value === null ? '' : String(c.value)} onChange={(e) => setCond(i, { value: e.target.value === '' ? null : inputType === 'number' ? Number(e.target.value) : e.target.value })} />
                )
              ) : <span />}
              {c.op === 'between' ? <input className={input} type={inputType} aria-label={t('tableui:filter.value2')} value={c.value2 === null ? '' : String(c.value2)} onChange={(e) => setCond(i, { value2: e.target.value === '' ? null : inputType === 'number' ? Number(e.target.value) : e.target.value })} /> : <span />}
              <Button size="sm" variant="ghost" aria-label={t('tableui:filter.remove')} onClick={() => setDraft({ ...draft, conditions: draft.conditions.filter((_x, k) => k !== i) })}>×</Button>
            </div>
          );
        })}
      </div>
      <div className="mt-3 flex items-center justify-between">
        <Button size="sm" variant="outline" onClick={() => setDraft({ ...draft, conditions: [...draft.conditions, { field: 'name', op: 'contains', value: '', value2: null, join: 'and' }] })}>{t('tableui:filter.addCondition')}</Button>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={draft.showSummaryRows} onChange={(e) => setDraft({ ...draft, showSummaryRows: e.target.checked })} />
          {t('tableui:filter.showSummary')}
        </label>
      </div>
    </Shell>
  );
};

export const DateRangeDialog = ({ open, onOpenChange, filter, onApply }: { open: boolean; onOpenChange: (o: boolean) => void; filter: TaskFilter; onApply: (f: TaskFilter) => void }) => {
  const { t } = useTranslation();
  const [from, setFrom] = useState(filter.from?.slice(0, 10) ?? '');
  const [to, setTo] = useState(filter.to?.slice(0, 10) ?? '');
  return (
    <Shell open={open} onOpenChange={onOpenChange} title={t('tableui:filter.rangeTitle')} width={420} footer={<><Dialog.Close asChild><Button variant="outline">{t('action.cancel')}</Button></Dialog.Close><Button variant="primary" onClick={() => { onApply({ ...filter, preset: 'dateRange', from: from ? `${from}T00:00:00` : null, to: to ? `${to}T23:59:59` : null }); onOpenChange(false); }}>{t('tableui:filter.apply')}</Button></>}>
      <div className="grid grid-cols-2 gap-3">
        <label className="text-sm"><span className="mb-1 block text-fg-muted">{t('tableui:filter.from')}</span><input className={input} type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></label>
        <label className="text-sm"><span className="mb-1 block text-fg-muted">{t('tableui:filter.to')}</span><input className={input} type="date" value={to} onChange={(e) => setTo(e.target.value)} /></label>
      </div>
    </Shell>
  );
};

export const UsingResourceDialog = ({ open, onOpenChange, filter, onApply }: { open: boolean; onOpenChange: (o: boolean) => void; filter: TaskFilter; onApply: (f: TaskFilter) => void }) => {
  const { t } = useTranslation();
  const { doc } = useSession();
  const [uid, setUid] = useState<number | null>(filter.resourceUid ?? doc.resources[0]?.uid ?? null);
  return (
    <Shell open={open} onOpenChange={onOpenChange} title={t('tableui:filter.resourceTitle')} width={420} footer={<><Dialog.Close asChild><Button variant="outline">{t('action.cancel')}</Button></Dialog.Close><Button variant="primary" disabled={uid === null} onClick={() => { onApply({ ...filter, preset: 'usingResource', resourceUid: uid }); onOpenChange(false); }}>{t('tableui:filter.apply')}</Button></>}>
      <label className="text-sm"><span className="mb-1 block text-fg-muted">{t('tableui:filter.resource')}</span>
        <select className={select} value={uid ?? ''} onChange={(e) => setUid(Number(e.target.value))}>
          {doc.resources.map((r) => <option key={r.uid} value={r.uid}>{r.name}</option>)}
        </select>
      </label>
    </Shell>
  );
};

// ---- group -----------------------------------------------------------------------------

const GROUP_FIELDS = ['critical', 'milestone', 'percentComplete', 'priority', 'constraintType', 'resources', 'start', 'finish', 'duration', 'summary', 'active', 'type', 'mode'];

export const GroupDialog = ({ open, onOpenChange, group, onApply }: { open: boolean; onOpenChange: (o: boolean) => void; group: TaskGroup; onApply: (g: TaskGroup) => void }) => {
  const { t } = useTranslation();
  const [draft, setDraft] = useState<TaskGroup>(group);
  useEffect(() => { if (open) setDraft(group.field ? group : { field: 'critical', descending: false, interval: null }); }, [open, group]);
  const kind = draft.field ? fieldDef(draft.field)?.kind : undefined;
  return (
    <Shell open={open} onOpenChange={onOpenChange} title={t('tableui:group.title')} width={460} footer={<><Dialog.Close asChild><Button variant="outline">{t('action.cancel')}</Button></Dialog.Close><Button variant="primary" onClick={() => { onApply(draft); onOpenChange(false); }}>{t('tableui:filter.apply')}</Button></>}>
      <div className="grid grid-cols-2 gap-3">
        <label className="text-sm"><span className="mb-1 block text-fg-muted">{t('tableui:group.field')}</span><FieldSelect value={draft.field ?? 'critical'} onChange={(v) => setDraft({ ...draft, field: v, interval: null })} extra={GROUP_FIELDS} /></label>
        <label className="text-sm"><span className="mb-1 block text-fg-muted">{t('tableui:group.order')}</span>
          <select className={select} value={draft.descending ? 'desc' : 'asc'} onChange={(e) => setDraft({ ...draft, descending: e.target.value === 'desc' })}>
            <option value="asc">{t('tableui:group.asc')}</option>
            <option value="desc">{t('tableui:group.desc')}</option>
          </select>
        </label>
        {kind === 'date' ? (
          <label className="text-sm"><span className="mb-1 block text-fg-muted">{t('tableui:group.interval')}</span>
            <select className={select} value={typeof draft.interval === 'string' ? draft.interval : 'day'} onChange={(e) => setDraft({ ...draft, interval: e.target.value as TaskGroup['interval'] })}>
              {(['day', 'week', 'month', 'quarter', 'year'] as const).map((i) => <option key={i} value={i}>{t(`tableui:group.${i}`)}</option>)}
            </select>
          </label>
        ) : kind === 'number' || kind === 'percent' || kind === 'currency' || kind === 'duration' ? (
          <label className="text-sm"><span className="mb-1 block text-fg-muted">{t('tableui:group.interval')}</span>
            <input className={input} type="number" min={0} placeholder={t('tableui:group.intervalNone')} value={typeof draft.interval === 'number' ? draft.interval : ''} onChange={(e) => setDraft({ ...draft, interval: e.target.value === '' ? null : Number(e.target.value) })} />
          </label>
        ) : null}
      </div>
    </Shell>
  );
};

// ---- sort ------------------------------------------------------------------------------

export const SortDialog = ({ open, onOpenChange, sort, onApply }: { open: boolean; onOpenChange: (o: boolean) => void; sort: TaskSort; onApply: (s: TaskSort) => void }) => {
  const { t } = useTranslation();
  const [keys, setKeys] = useState<{ field: string; descending: boolean }[]>([]);
  const [keepOutline, setKeepOutline] = useState(true);
  useEffect(() => {
    if (open) {
      setKeys([0, 1, 2].map((i) => sort.keys[i] ?? { field: '', descending: false }));
      setKeepOutline(sort.keepOutline);
    }
  }, [open, sort]);
  const labels = [t('tableui:sort.key1'), t('tableui:sort.key2'), t('tableui:sort.key3')];
  return (
    <Shell open={open} onOpenChange={onOpenChange} title={t('tableui:sort.title')} width={520} footer={<><Button variant="ghost" onClick={() => { onApply({ keys: [], keepOutline: true }); onOpenChange(false); }}>{t('tableui:sort.reset')}</Button><Dialog.Close asChild><Button variant="outline">{t('action.cancel')}</Button></Dialog.Close><Button variant="primary" onClick={() => { onApply({ keys: keys.filter((k) => k.field), keepOutline }); onOpenChange(false); }}>{t('tableui:filter.apply')}</Button></>}>
      <div className="flex flex-col gap-2">
        {keys.map((k, i) => (
          <div key={i} className="grid grid-cols-[110px_1fr_140px] items-center gap-2 text-sm">
            <span className="text-fg-muted">{labels[i]}</span>
            <KeyField value={k.field} onChange={(v) => setKeys(keys.map((x, j) => (j === i ? { ...x, field: v } : x)))} none={t('tableui:sort.none')} />
            <select className={select} value={k.descending ? 'desc' : 'asc'} onChange={(e) => setKeys(keys.map((x, j) => (j === i ? { ...x, descending: e.target.value === 'desc' } : x)))} aria-label={t('tableui:group.order')}>
              <option value="asc">{t('tableui:group.asc')}</option>
              <option value="desc">{t('tableui:group.desc')}</option>
            </select>
          </div>
        ))}
      </div>
      <label className="mt-3 flex items-center gap-2 text-sm">
        <input type="checkbox" checked={keepOutline} onChange={(e) => setKeepOutline(e.target.checked)} />
        {t('tableui:sort.keepOutline')}
      </label>
    </Shell>
  );
};

const KeyField = ({ value, onChange, none }: { value: string; onChange: (v: string) => void; none: string }) => {
  const { doc } = useSession();
  const keys = useMemo(() => ['id', ...FILTER_FIELDS, ...GROUP_FIELDS.filter((k) => !FILTER_FIELDS.includes(k)), ...allCustomFieldKeys()], []);
  return (
    <select className={select} value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="">{none}</option>
      {keys.map((k) => <option key={k} value={k}>{fieldLabel(doc, k)}</option>)}
    </select>
  );
};

// ---- baseline --------------------------------------------------------------------------

export const BaselineDialog = ({ open, onOpenChange, mode }: { open: boolean; onOpenChange: (o: boolean) => void; mode: 'set' | 'clear' }) => {
  const { t } = useTranslation();
  const { doc } = useSession();
  const locale = currentLocale();
  const [index, setIndex] = useState(0);
  const [scope, setScope] = useState<'entire' | 'selected'>('entire');
  const name = (i: number) => (i === 0 ? t('tableui:baseline.name') : t('tableui:baseline.numbered', { n: i }));
  const saved = (i: number) => doc.project.baselineDates[String(i)];
  const run = () => {
    const uids = scope === 'selected' ? selectedUids(doc) : null;
    if (mode === 'set') session.update(t('tableui:baseline.set'), saveBaseline(index, uids));
    else session.update(t('tableui:baseline.clear'), clearBaseline(index, uids));
    toast.success(mode === 'set' ? t('tableui:baseline.setDone') : t('tableui:baseline.clearDone'));
    onOpenChange(false);
  };
  return (
    <Shell open={open} onOpenChange={onOpenChange} title={mode === 'set' ? t('tableui:baseline.title') : t('tableui:baseline.clearTitle')} width={440} footer={<><Dialog.Close asChild><Button variant="outline">{t('action.cancel')}</Button></Dialog.Close><Button variant={mode === 'set' ? 'primary' : 'danger'} onClick={run}>{t('action.ok')}</Button></>}>
      <label className="text-sm"><span className="mb-1 block text-fg-muted">{t('tableui:baseline.which')}</span>
        <select className={select} value={index} onChange={(e) => setIndex(Number(e.target.value))}>
          {Array.from({ length: 11 }, (_v, i) => i).map((i) => (
            <option key={i} value={i}>
              {name(i)} ({saved(i) ? t('tableui:baseline.savedOn', { date: fmtDateTime(saved(i), locale) }) : t('tableui:baseline.notSaved')})
            </option>
          ))}
        </select>
      </label>
      <fieldset className="mt-3 text-sm">
        <legend className="mb-1 text-fg-muted">{t('tableui:baseline.scope')}</legend>
        <label className={cn('mr-4 inline-flex items-center gap-2')}><input type="radio" name="bl-scope" checked={scope === 'entire'} onChange={() => setScope('entire')} />{t('tableui:baseline.entire')}</label>
        <label className="inline-flex items-center gap-2"><input type="radio" name="bl-scope" checked={scope === 'selected'} onChange={() => setScope('selected')} />{t('tableui:baseline.selected')}</label>
      </fieldset>
    </Shell>
  );
};

export type { ColumnConfig };
