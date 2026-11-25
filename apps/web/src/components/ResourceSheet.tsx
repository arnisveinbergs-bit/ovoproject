import { addResource, deleteResources, updateResource, type ProjectDocument, type Resource } from '@ovoproject/core';
import { fmtCurrency, fmtNumber, fmtWork } from '@ovoproject/shared';
import { useVirtualizer } from '@tanstack/react-virtual';
import { UserRoundX } from 'lucide-react';
import { useCallback, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { getUi, session, setUi, useSession, useUi } from '@/app/store';
import { i18next, currentLocale } from '@/lib/i18n';
import { cn } from '@/lib/cn';
import { ROW_HEIGHT } from './TaskTable';

type Key = 'id' | 'indicators' | 'name' | 'type' | 'materialLabel' | 'initials' | 'group' | 'maxUnits' | 'standardRate' | 'overtimeRate' | 'costPerUse' | 'accrueAt' | 'calendar' | 'work' | 'cost';

interface Ctx {
  doc: ProjectDocument;
  locale: ReturnType<typeof currentLocale>;
}

interface Column {
  key: Key;
  width: number;
  align?: 'left' | 'right' | 'center';
  editor?: 'text' | 'select';
  options?: (r: Resource, ctx: Ctx) => { value: string; label: string }[];
  cell: (r: Resource, ctx: Ctx) => ReactNode;
  editValue?: (r: Resource, ctx: Ctx) => string;
  commit?: (r: Resource, value: string) => boolean | void;
}

const t = (key: string, o?: Record<string, unknown>) => i18next.t(key, o);
const num = (v: string): number | null => {
  const n = Number(v.replace(/[%\s]/g, '').replace(',', '.'));
  return Number.isFinite(n) ? n : null;
};
const rate = (r: Resource) => r.costRateTables[0]?.[0];
const RATE_UNITS = ['h', 'd', 'w', 'mo', 'y', 'm'] as const;

/** "50 €/h" → amount + unit; a bare number keeps the current unit. */
const parseRate = (text: string, current: (typeof RATE_UNITS)[number]): { amount: number; unit: (typeof RATE_UNITS)[number] } | null => {
  const m = /^\s*([\d.,]+)\s*[^\d/]*\/?\s*([a-zA-Zā-ž]*)\s*$/u.exec(text);
  if (!m) return null;
  const amount = num(m[1]!);
  if (amount === null) return null;
  const u = (m[2] ?? '').toLowerCase();
  const unit = u === '' ? current : RATE_UNITS.find((x) => t(`resources:rateUnit.${x}`).replace('/', '') === u || x === u) ?? current;
  return { amount, unit };
};

const upd = (uid: number, patch: Parameters<typeof updateResource>[1], label = 'resources:edit.update') => {
  session.update(t(label), updateResource(uid, patch));
  return true;
};

export const RESOURCE_COLUMNS: Column[] = [
  { key: 'id', width: 44, align: 'right', cell: (r) => r.id },
  { key: 'indicators', width: 40, align: 'center', cell: (r) => (r.overallocated ? <UserRoundX className="inline h-3.5 w-3.5 text-danger" aria-label={t('resources:indicator.overallocatedResource')} /> : null) },
  { key: 'name', width: 220, editor: 'text', cell: (r) => r.name, editValue: (r) => r.name, commit: (r, v) => upd(r.uid, { name: v }) },
  {
    key: 'type',
    width: 100,
    editor: 'select',
    options: () => (['work', 'material', 'cost'] as const).map((v) => ({ value: v, label: t(`resources:type.${v}`) })),
    cell: (r) => t(`resources:type.${r.type}`),
    editValue: (r) => r.type,
    commit: (r, v) => upd(r.uid, { type: v as Resource['type'] }),
  },
  { key: 'materialLabel', width: 90, editor: 'text', cell: (r) => r.materialLabel ?? '', editValue: (r) => r.materialLabel ?? '', commit: (r, v) => upd(r.uid, { materialLabel: v || null }) },
  { key: 'initials', width: 60, editor: 'text', cell: (r) => r.initials ?? '', editValue: (r) => r.initials ?? '', commit: (r, v) => upd(r.uid, { initials: v || null }) },
  { key: 'group', width: 100, editor: 'text', cell: (r) => r.group ?? '', editValue: (r) => r.group ?? '', commit: (r, v) => upd(r.uid, { group: v || null }) },
  {
    key: 'maxUnits',
    width: 90,
    align: 'right',
    editor: 'text',
    cell: (r, ctx) => (r.type === 'work' && r.maxUnits !== null ? `${fmtNumber(r.maxUnits, ctx.locale)}%` : ''),
    editValue: (r) => (r.maxUnits === null ? '' : String(r.maxUnits)),
    commit: (r, v) => {
      const n = num(v);
      return n === null ? false : upd(r.uid, { maxUnits: n });
    },
  },
  {
    key: 'standardRate',
    width: 110,
    align: 'right',
    editor: 'text',
    cell: (r, ctx) => {
      const e = rate(r);
      if (!e || r.type === 'cost') return '';
      return `${fmtCurrency(e.standardRate, ctx.locale, ctx.doc.project.currencyCode, ctx.doc.project.currencyDigits)}${r.type === 'work' ? t(`resources:rateUnit.${e.standardRateUnit}`) : ''}`;
    },
    editValue: (r) => {
      const e = rate(r);
      return e ? `${e.standardRate}${r.type === 'work' ? t(`resources:rateUnit.${e.standardRateUnit}`) : ''}` : '';
    },
    commit: (r, v) => {
      const parsed = parseRate(v, rate(r)?.standardRateUnit ?? 'h');
      return parsed ? upd(r.uid, { standardRate: parsed.amount, standardRateUnit: parsed.unit }, 'resources:edit.rate') : false;
    },
  },
  {
    key: 'overtimeRate',
    width: 110,
    align: 'right',
    editor: 'text',
    cell: (r, ctx) => (r.type !== 'work' || !rate(r) ? '' : `${fmtCurrency(rate(r)!.overtimeRate, ctx.locale, ctx.doc.project.currencyCode, ctx.doc.project.currencyDigits)}${t(`resources:rateUnit.${rate(r)!.overtimeRateUnit}`)}`),
    editValue: (r) => (rate(r) ? String(rate(r)!.overtimeRate) : ''),
    commit: (r, v) => {
      const n = num(v);
      return n === null ? false : upd(r.uid, { overtimeRate: n }, 'resources:edit.rate');
    },
  },
  {
    key: 'costPerUse',
    width: 100,
    align: 'right',
    editor: 'text',
    cell: (r, ctx) => (r.type === 'cost' || !rate(r) ? '' : fmtCurrency(rate(r)!.costPerUse, ctx.locale, ctx.doc.project.currencyCode, ctx.doc.project.currencyDigits)),
    editValue: (r) => (rate(r) ? String(rate(r)!.costPerUse) : ''),
    commit: (r, v) => {
      const n = num(v);
      return n === null ? false : upd(r.uid, { costPerUse: n }, 'resources:edit.rate');
    },
  },
  {
    key: 'accrueAt',
    width: 100,
    editor: 'select',
    options: () => (['start', 'prorated', 'end'] as const).map((v) => ({ value: v, label: t(`resources:accrue.${v}`) })),
    cell: (r) => t(`resources:accrue.${r.accrueAt}`),
    editValue: (r) => r.accrueAt,
    commit: (r, v) => upd(r.uid, { accrueAt: v as Resource['accrueAt'] }),
  },
  {
    key: 'calendar',
    width: 140,
    editor: 'select',
    options: (_r, ctx) => ctx.doc.calendars.filter((c) => c.resourceUid === null).map((c) => ({ value: String(c.uid), label: c.name })),
    cell: (r, ctx) => {
      const own = r.calendarUid !== null ? ctx.doc.calendars.find((c) => c.uid === r.calendarUid) : undefined;
      const base = own?.resourceUid === r.uid && own.baseUid !== null ? ctx.doc.calendars.find((c) => c.uid === own.baseUid) : own;
      return base?.name ?? '';
    },
    editValue: (r, ctx) => {
      const own = r.calendarUid !== null ? ctx.doc.calendars.find((c) => c.uid === r.calendarUid) : undefined;
      const base = own?.resourceUid === r.uid && own.baseUid !== null ? own.baseUid : own?.uid;
      return base === undefined || base === null ? '' : String(base);
    },
    commit: (r, v) => {
      const uid = Number(v);
      if (!Number.isFinite(uid)) return false;
      session.update(t('resources:edit.calendar'), (d) => {
        const res = d.resources.find((x) => x.uid === r.uid);
        if (!res) return;
        const own = res.calendarUid !== null ? d.calendars.find((c) => c.uid === res.calendarUid) : undefined;
        if (own && own.resourceUid === r.uid) own.baseUid = uid;
        else res.calendarUid = uid;
      });
      session.update(t('resources:edit.calendar'), (d) => void updateResource(r.uid, {})(d));
      return true;
    },
  },
  { key: 'work', width: 90, align: 'right', cell: (r, ctx) => (r.type !== 'work' || !r.work || r.work.minutes === 0 ? '' : fmtWork(r.work, ctx.locale)) },
  { key: 'cost', width: 100, align: 'right', cell: (r, ctx) => (!r.cost ? '' : fmtCurrency(r.cost, ctx.locale, ctx.doc.project.currencyCode, ctx.doc.project.currencyDigits)) },
];

const WIDTH = RESOURCE_COLUMNS.reduce((w, c) => w + c.width, 0);

export const insertResource = () => {
  let uid = 0;
  session.update(t('resources:edit.insert'), (d) => {
    uid = addResource({ name: '' })(d);
  });
  setUi({ selectedResourceUid: uid, editRequest: { uid, column: 'resource:name' } });
};

export const deleteSelectedResource = () => {
  const selected = getUi().selectedResourceUid;
  const index = session.doc.resources.findIndex((r) => r.uid === selected);
  if (index < 0) return;
  session.update(t('resources:edit.delete'), deleteResources([selected!]));
  const next = session.doc.resources[Math.min(index, session.doc.resources.length - 1)];
  setUi({ selectedResourceUid: next?.uid ?? null });
};

interface Editing {
  uid: number;
  column: Key;
  value: string;
}

/** Resource Sheet: editable list of resources with work, cost and over-allocation. */
export const ResourceSheet = () => {
  const { t: tr } = useTranslation();
  const { doc } = useSession();
  const ui = useUi();
  const locale = currentLocale();
  const ctx = useMemo<Ctx>(() => ({ doc, locale }), [doc, locale]);
  const rows = doc.resources;
  const bodyRef = useRef<HTMLDivElement>(null);
  const headerRef = useRef<HTMLDivElement>(null);
  const virtualizer = useVirtualizer({ count: rows.length, getScrollElement: () => bodyRef.current, estimateSize: () => ROW_HEIGHT, overscan: 10 });
  const [editing, setEditing] = useState<Editing | null>(null);
  const [column, setColumn] = useState<Key>('name');
  const selectedIndex = rows.findIndex((r) => r.uid === ui.selectedResourceUid);

  // Editor requested from outside (new resource inserted).
  if (ui.editRequest?.column === 'resource:name' && (!editing || editing.uid !== ui.editRequest.uid)) {
    const r = rows.find((x) => x.uid === ui.editRequest!.uid);
    if (r) {
      setColumn('name');
      setEditing({ uid: r.uid, column: 'name', value: r.name });
    }
    setUi({ editRequest: null });
  }

  const startEditing = useCallback(
    (r: Resource, col: Key, initial?: string) => {
      const c = RESOURCE_COLUMNS.find((x) => x.key === col);
      if (!c?.editor) return;
      setColumn(col);
      setEditing({ uid: r.uid, column: col, value: initial ?? c.editValue?.(r, ctx) ?? '' });
    },
    [ctx],
  );

  const commitEdit = useCallback(() => {
    if (!editing) return;
    const c = RESOURCE_COLUMNS.find((x) => x.key === editing.column);
    const r = doc.resources.find((x) => x.uid === editing.uid);
    setEditing(null);
    if (!c?.commit || !r) return;
    if (editing.value === (c.editValue?.(r, ctx) ?? '')) return;
    if (c.commit(r, editing.value) === false) setEditing({ ...editing });
    bodyRef.current?.focus();
  }, [editing, doc, ctx]);

  const move = (delta: number) => {
    const next = Math.min(rows.length - 1, Math.max(0, (selectedIndex < 0 ? 0 : selectedIndex) + delta));
    const r = rows[next];
    if (r) {
      setUi({ selectedResourceUid: r.uid });
      virtualizer.scrollToIndex(next);
    }
  };

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (editing) return;
    const current = selectedIndex >= 0 ? rows[selectedIndex] : undefined;
    const colIndex = RESOURCE_COLUMNS.findIndex((c) => c.key === column);
    switch (e.key) {
      case 'ArrowDown':
        e.preventDefault();
        move(1);
        return;
      case 'ArrowUp':
        e.preventDefault();
        move(-1);
        return;
      case 'ArrowRight':
      case 'Tab':
        if (e.key === 'Tab' && e.shiftKey) {
          e.preventDefault();
          setColumn(RESOURCE_COLUMNS[Math.max(0, colIndex - 1)]!.key);
          return;
        }
        e.preventDefault();
        setColumn(RESOURCE_COLUMNS[Math.min(RESOURCE_COLUMNS.length - 1, colIndex + 1)]!.key);
        return;
      case 'ArrowLeft':
        e.preventDefault();
        setColumn(RESOURCE_COLUMNS[Math.max(0, colIndex - 1)]!.key);
        return;
      case 'Enter':
      case 'F2':
        e.preventDefault();
        if (current) startEditing(current, column);
        return;
      case 'Insert':
        e.preventDefault();
        insertResource();
        return;
      case 'Delete':
        e.preventDefault();
        deleteSelectedResource();
        return;
      default:
        break;
    }
    if (current && e.key.length === 1 && !e.metaKey && !e.ctrlKey && !e.altKey) {
      const c = RESOURCE_COLUMNS.find((x) => x.key === column);
      if (c?.editor === 'text') {
        e.preventDefault();
        startEditing(current, column, e.key);
      }
    }
  };

  return (
    <div className="flex h-full flex-col text-[13px]">
      <div className="shrink-0 overflow-hidden border-b bg-surface-2" style={{ height: ROW_HEIGHT + 1 }}>
        <div ref={headerRef} className="flex" style={{ width: WIDTH }}>
          {RESOURCE_COLUMNS.map((c) => (
            <div key={c.key} className="grid-cell grid-row font-medium text-fg-muted" style={{ width: c.width, textAlign: c.align ?? 'left' }}>
              {tr(`resources:column.${c.key}`)}
            </div>
          ))}
        </div>
      </div>
      <div
        ref={bodyRef}
        role="grid"
        aria-rowcount={rows.length}
        aria-label={tr('resources:view.resourceSheet')}
        className="relative flex-1 overflow-auto outline-none"
        tabIndex={0}
        onKeyDown={onKeyDown}
        onScroll={(e) => {
          if (headerRef.current) headerRef.current.style.transform = `translateX(-${e.currentTarget.scrollLeft}px)`;
        }}
        onMouseDown={(e) => {
          const cell = (e.target as HTMLElement).closest<HTMLElement>('[data-col]');
          const rowEl = (e.target as HTMLElement).closest<HTMLElement>('[data-ruid]');
          if (!rowEl) return;
          const uid = Number(rowEl.dataset.ruid);
          if (editing && editing.uid === uid) return;
          setUi({ selectedResourceUid: uid });
          if (cell?.dataset.col) setColumn(cell.dataset.col as Key);
          if (!(e.target as HTMLElement).closest('input,select')) bodyRef.current?.focus();
        }}
        onDoubleClick={(e) => {
          const cell = (e.target as HTMLElement).closest<HTMLElement>('[data-col]');
          const rowEl = (e.target as HTMLElement).closest<HTMLElement>('[data-ruid]');
          const r = rowEl ? rows.find((x) => x.uid === Number(rowEl.dataset.ruid)) : undefined;
          if (r && cell) startEditing(r, cell.dataset.col as Key);
        }}
      >
        {rows.length === 0 ? <div className="p-6 text-sm text-fg-muted">{tr('resources:empty')}</div> : null}
        <div style={{ height: virtualizer.getTotalSize(), width: WIDTH, position: 'relative' }}>
          {virtualizer.getVirtualItems().map((item) => {
            const r = rows[item.index]!;
            const selected = r.uid === ui.selectedResourceUid;
            return (
              <div key={r.uid} role="row" aria-selected={selected} data-ruid={r.uid} className={cn('absolute left-0 top-0 flex grid-row', selected ? 'bg-accent-soft/60 dark:bg-accent-soft/30' : item.index % 2 ? 'bg-surface' : 'bg-bg')} style={{ transform: `translateY(${item.start}px)`, width: WIDTH }}>
                {RESOURCE_COLUMNS.map((c) => {
                  const isEditing = editing?.uid === r.uid && editing.column === c.key;
                  const cursor = selected && column === c.key;
                  return (
                    <div key={c.key} role="gridcell" data-col={c.key} className={cn('grid-cell grid-row', cursor && 'ring-1 ring-inset ring-accent')} style={{ width: c.width, textAlign: c.align ?? 'left' }}>
                      {isEditing && c.editor === 'select' ? (
                        <select
                          className="h-6 w-full rounded border border-focus bg-surface text-[13px] outline-none"
                          // eslint-disable-next-line jsx-a11y/no-autofocus
                          autoFocus
                          value={editing.value}
                          onChange={(e) => {
                            const value = e.target.value;
                            setEditing(null);
                            c.commit?.(r, value);
                            bodyRef.current?.focus();
                          }}
                          onBlur={() => setEditing(null)}
                          onKeyDown={(e) => {
                            e.stopPropagation();
                            if (e.key === 'Escape') setEditing(null);
                          }}
                        >
                          {(c.options?.(r, ctx) ?? []).map((o) => (
                            <option key={o.value} value={o.value}>
                              {o.label}
                            </option>
                          ))}
                        </select>
                      ) : isEditing ? (
                        <input
                          className="h-6 w-full rounded border border-focus bg-surface px-1 text-[13px] outline-none"
                          // eslint-disable-next-line jsx-a11y/no-autofocus
                          autoFocus
                          onFocus={(e) => e.currentTarget.select()}
                          value={editing.value}
                          onChange={(e) => setEditing({ ...editing, value: e.target.value })}
                          onBlur={commitEdit}
                          onKeyDown={(e) => {
                            e.stopPropagation();
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              commitEdit();
                            } else if (e.key === 'Escape') {
                              setEditing(null);
                              bodyRef.current?.focus();
                            } else if (e.key === 'Tab') {
                              e.preventDefault();
                              commitEdit();
                              const i = RESOURCE_COLUMNS.findIndex((x) => x.key === c.key);
                              setColumn(RESOURCE_COLUMNS[(i + (e.shiftKey ? RESOURCE_COLUMNS.length - 1 : 1)) % RESOURCE_COLUMNS.length]!.key);
                            }
                          }}
                        />
                      ) : (
                        c.cell(r, ctx)
                      )}
                    </div>
                  );
                })}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
