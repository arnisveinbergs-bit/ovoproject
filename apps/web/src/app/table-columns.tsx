import { customFieldDefinition, fieldDef, indicatorFor, setCustomFieldValue, taskFieldValue, type ColumnConfig, type ProjectDocument, type Task } from '@ovoproject/core';
import { IndicatorIcon } from '@/components/tableui/IndicatorIcon';
import { fmtCurrency, fmtDate, fmtDuration, fmtNumber, fmtPercent, fmtWork, unitAliases } from '@ovoproject/shared';
import { parseDuration, reschedule } from '@ovoproject/core';
import type { ReactNode } from 'react';
import { commitDuration, commitFinish, commitName, commitPercent, commitPredecessors, commitResourceNames, commitStart } from './actions';
import { currentLocale, i18next } from '@/lib/i18n';
import { session } from './store';

/** Column definitions for task tables: built-in keys plus any custom field key. */

export interface CellCtx {
  doc: ProjectDocument;
  locale: ReturnType<typeof currentLocale>;
  preds: Map<number, string>;
  res: Map<number, string>;
  baselineIndex: number;
  t: (k: string, o?: Record<string, unknown>) => string;
}

export interface TaskColumn {
  key: string;
  width: number;
  align?: 'left' | 'right' | 'center';
  editor?: 'text' | 'date' | 'number' | 'flag' | 'select';
  /** Options for the select editor (lookup tables). */
  options?: (ctx: CellCtx) => { value: string; label: string }[];
  editable?: (t: Task) => boolean;
  cell: (t: Task, ctx: CellCtx) => ReactNode;
  editValue?: (t: Task, ctx: CellCtx) => string;
  commit?: (t: Task, value: string) => boolean | void;
}

const notSummary = (t: Task) => !t.summary && !t.blank;
const notBlank = (t: Task) => !t.blank;
const toDateInput = (value: string | null) => (value ? value.slice(0, 10) : '');
const t = (k: string, o?: Record<string, unknown>) => i18next.t(k, o);

const DEFAULT_WIDTHS: Record<string, number> = { id: 44, indicators: 40, wbs: 80, name: 360, duration: 90, start: 100, finish: 100, predecessors: 140, resources: 200, percentComplete: 80, work: 80, cost: 100, notes: 160, successors: 120 };

export const DEFAULT_COLUMNS: Record<string, string[]> = {
  gantt: ['id', 'indicators', 'wbs', 'name', 'duration', 'start', 'finish', 'predecessors', 'resources', 'percentComplete', 'work', 'cost'],
  trackingGantt: ['id', 'indicators', 'name', 'percentComplete', 'start', 'finish', 'baselineStart', 'baselineFinish', 'startVariance', 'finishVariance', 'work', 'cost'],
  taskSheet: ['id', 'indicators', 'wbs', 'name', 'duration', 'start', 'finish', 'predecessors', 'resources', 'percentComplete', 'work', 'cost', 'constraintType', 'constraintDate', 'deadline', 'totalSlack', 'notes'],
};

export const defaultColumns = (view: string): ColumnConfig[] => (DEFAULT_COLUMNS[view] ?? DEFAULT_COLUMNS.gantt!).map((field) => ({ field, width: DEFAULT_WIDTHS[field] ?? 100 }));

const durationCell = (v: unknown, ctx: CellCtx, est = false) => (v && typeof v === 'object' ? fmtDuration(v as { minutes: number; unit: 'd' }, ctx.locale, ctx.doc.project, est) : '');
const dateCell = (v: unknown, ctx: CellCtx) => (typeof v === 'string' ? fmtDate(v, ctx.locale) : '');
const moneyCell = (v: unknown, ctx: CellCtx) => (typeof v === 'number' ? fmtCurrency(v, ctx.locale, ctx.doc.project.currencyCode, ctx.doc.project.currencyDigits) : '');

/** Generic column for any field key; special editors for the editable built-ins. */
export const columnFor = (field: string, width?: number): TaskColumn | null => {
  const def = fieldDef(field);
  if (!def) return null;
  const w = width ?? DEFAULT_WIDTHS[field] ?? (def.kind === 'text' ? 140 : 100);
  switch (field) {
    case 'id':
      return { key: field, width: w, align: 'right', cell: (x) => (x.blank ? '' : x.id) };
    case 'indicators':
      return { key: field, width: w, align: 'center', cell: () => null }; // rendered by the table
    case 'name':
      return { key: field, width: w, editor: 'text', editable: () => true, cell: (x) => x.name, editValue: (x) => x.name, commit: (x, v) => commitName(x.uid, v) };
    case 'duration':
      return { key: field, width: w, align: 'right', editor: 'text', editable: notSummary, cell: (x, ctx) => fmtDuration(x.duration, ctx.locale, ctx.doc.project, x.estimated), editValue: (x, ctx) => fmtDuration(x.duration, ctx.locale, ctx.doc.project, x.estimated), commit: (x, v) => commitDuration(x.uid, v) };
    case 'start':
      return { key: field, width: w, editor: 'date', editable: notSummary, cell: (x, ctx) => fmtDate(x.start, ctx.locale), editValue: (x) => toDateInput(x.start), commit: (x, v) => commitStart(x.uid, v) };
    case 'finish':
      return { key: field, width: w, editor: 'date', editable: notSummary, cell: (x, ctx) => fmtDate(x.finish, ctx.locale), editValue: (x) => toDateInput(x.finish), commit: (x, v) => commitFinish(x.uid, v) };
    case 'predecessors':
      return { key: field, width: w, editor: 'text', editable: notBlank, cell: (x, ctx) => ctx.preds.get(x.uid) ?? '', editValue: (x, ctx) => ctx.preds.get(x.uid) ?? '', commit: (x, v) => commitPredecessors(x.uid, v) };
    case 'resources':
      return { key: field, width: w, editor: 'text', editable: notSummary, cell: (x, ctx) => ctx.res.get(x.uid) ?? '', editValue: (x, ctx) => ctx.res.get(x.uid) ?? '', commit: (x, v) => commitResourceNames(x.uid, v) };
    case 'percentComplete':
      return { key: field, width: w, align: 'right', editor: 'number', editable: notSummary, cell: (x, ctx) => (x.blank ? '' : fmtPercent(x.percentComplete, ctx.locale)), editValue: (x) => String(x.percentComplete), commit: (x, v) => commitPercent(x.uid, v) };
    case 'work':
    case 'baselineWork':
    case 'workVariance':
      return { key: field, width: w, align: 'right', cell: (x, ctx) => { const v = taskFieldValue(ctx.doc, x, field, ctx.baselineIndex); return v && typeof v === 'object' && v.minutes !== 0 ? fmtWork(v, ctx.locale) : ''; } };
    case 'constraintType':
    case 'type':
    case 'mode':
      return { key: field, width: w, cell: (x) => (x.blank ? '' : t(`tasks:${def.enumNs}.${String(taskFieldValue(session.doc, x, field))}`)) };
    case 'fixedCost':
      return {
        key: field,
        width: w,
        align: 'right',
        editor: 'number',
        editable: notSummary,
        cell: (x, ctx) => moneyCell(x.fixedCost, ctx),
        editValue: (x) => (x.fixedCost === null ? '' : String(x.fixedCost)),
        commit: (x, v) => {
          const n = v.trim() === '' ? null : Number(v.replace(',', '.'));
          if (n !== null && !Number.isFinite(n)) return false;
          session.update(t('edit.cost'), (d) => {
            const task = d.tasks.find((y) => y.uid === x.uid);
            if (task) task.fixedCost = n;
            reschedule(d);
          });
          return true;
        },
      };
    default:
      break;
  }
  // Custom fields are editable; computed fields are read-only.
  const custom = def.custom;
  const plainCell = (x: Task, ctx: CellCtx): ReactNode => {
    const v = taskFieldValue(ctx.doc, x, field, ctx.baselineIndex);
    switch (def.kind) {
      case 'date':
        return dateCell(v, ctx);
      case 'duration':
        return durationCell(v, ctx);
      case 'currency':
        return moneyCell(v, ctx);
      case 'flag':
        return v ? ctx.t('tableui:field.yes') : custom ? '' : ctx.t('tableui:field.no');
      case 'number':
        return typeof v === 'number' ? fmtNumber(v, ctx.locale, { maximumFractionDigits: 2 }) : '';
      case 'percent':
        return typeof v === 'number' ? fmtPercent(v, ctx.locale) : '';
      default:
        return typeof v === 'string' ? v : v === null || v === undefined ? '' : String(v);
    }
  };
  const cell = (x: Task, ctx: CellCtx): ReactNode => {
    if (x.blank) return '';
    if (custom) {
      const rule = indicatorFor(ctx.doc, x, field);
      if (rule) {
        const hide = customFieldDefinition(ctx.doc, field)?.indicatorsHideValue ?? true;
        return (
          <span className="inline-flex items-center gap-1">
            <IndicatorIcon icon={rule.icon} color={rule.color} />
            {hide ? null : plainCell(x, ctx)}
          </span>
        );
      }
    }
    return plainCell(x, ctx);
  };
  if (!custom) return { key: field, width: w, align: def.kind === 'text' || def.kind === 'date' || def.kind === 'enum' ? 'left' : 'right', cell };
  const lookupDef = customFieldDefinition(session.doc, field);
  const hasLookup = !!lookupDef && lookupDef.lookup.length > 0 && lookupDef.lookupOnly;
  const editor = hasLookup ? 'select' : def.kind === 'date' ? 'date' : def.kind === 'flag' ? 'flag' : def.kind === 'number' || def.kind === 'currency' ? 'number' : 'text';
  return {
    key: field,
    width: w,
    align: def.kind === 'number' || def.kind === 'currency' || def.kind === 'duration' ? 'right' : 'left',
    editor,
    options: (ctx) => [{ value: '', label: '' }, ...(customFieldDefinition(ctx.doc, field)?.lookup ?? []).map((e) => ({ value: e.value, label: e.description ? `${e.value} — ${e.description}` : e.value }))],
    editable: notBlank,
    cell,
    editValue: (x, ctx) => {
      const v = taskFieldValue(ctx.doc, x, field, ctx.baselineIndex);
      if (v === null || v === undefined) return '';
      if (typeof v === 'object') return fmtDuration(v, ctx.locale, ctx.doc.project);
      if (typeof v === 'boolean') return v ? '1' : '';
      if (def.kind === 'date') return toDateInput(v as string);
      return String(v);
    },
    commit: (x, raw) => {
      const v = raw.trim();
      let value: string | number | boolean | { minutes: number; unit: 'd' } | null = null;
      if (v !== '') {
        if (def.kind === 'number' || def.kind === 'currency') {
          const n = Number(v.replace(',', '.'));
          if (!Number.isFinite(n)) return false;
          value = n;
        } else if (def.kind === 'date') {
          value = /^\d{4}-\d{2}-\d{2}$/.test(v) ? `${v}T${session.doc.project.defaultStartTime}:00` : v;
        } else if (def.kind === 'flag') value = v === '1' || v.toLowerCase() === 'true' || v.toLowerCase() === t('tableui:field.yes').toLowerCase();
        else if (def.kind === 'duration') {
          const d = parseDuration(v, session.doc.project.defaultDurationUnit, session.doc.project, unitAliases(currentLocale()));
          if (!d) return false;
          value = d as { minutes: number; unit: 'd' };
        } else value = v;
      }
      session.update(t('edit.customField'), setCustomFieldValue(x.uid, field, value));
      return true;
    },
  };
};
