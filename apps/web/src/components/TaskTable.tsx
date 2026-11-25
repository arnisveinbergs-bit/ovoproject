import { setTaskExpanded, type ProjectDocument, type Task } from '@ovoproject/core';
import { fmtCurrency, fmtDate, fmtDuration, fmtNumber, fmtPercent, fmtWork, localDateTimeToDate } from '@ovoproject/shared';
import { useVirtualizer } from '@tanstack/react-virtual';
import { ChevronDown, ChevronRight, Diamond, Lock, StickyNote, UserRoundX } from 'lucide-react';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { commitDuration, commitFinish, commitName, commitPercent, commitPredecessors, commitResourceNames, commitStart, deleteSelected, indentSelected, insertTaskAbove, outdentSelected } from '@/app/actions';
import { predecessorTexts, resourceTexts } from '@/app/predecessors';
import { getUi, selectOnly, selectRange, selectToggle, session, setUi, useSession, useUi } from '@/app/store';
import { currentLocale } from '@/lib/i18n';
import { cn } from '@/lib/cn';
import { RowContextMenu, type RowMenuState } from './RowContextMenu';

export const ROW_HEIGHT = 28;
const INDENT = 16;

type ColumnKey = 'id' | 'indicators' | 'wbs' | 'name' | 'duration' | 'start' | 'finish' | 'predecessors' | 'resources' | 'percentComplete' | 'work' | 'cost';

interface Column {
  key: ColumnKey;
  width: number;
  align?: 'left' | 'right' | 'center';
  /** Editor kind; undefined = read-only. */
  editor?: 'text' | 'date' | 'number';
  editable?: (t: Task) => boolean;
  cell: (t: Task, ctx: Ctx) => ReactNode;
  /** Raw value shown in the editor. */
  editValue?: (t: Task, ctx: Ctx) => string;
  commit?: (t: Task, value: string) => boolean | void;
}

interface Ctx {
  doc: ProjectDocument;
  locale: ReturnType<typeof currentLocale>;
  res: Map<number, string>;
  preds: Map<number, string>;
  t: (k: string, o?: Record<string, unknown>) => string;
}

const toDateInput = (value: string | null) => (value ? value.slice(0, 10) : '');
const notSummary = (t: Task) => !t.summary && !t.blank;

export const COLUMNS: Column[] = [
  { key: 'id', width: 44, align: 'right', cell: (t) => (t.blank ? '' : t.id) },
  {
    key: 'indicators',
    width: 40,
    align: 'center',
    cell: (t, ctx) => (
      <span className="inline-flex items-center gap-0.5 text-fg-muted">
        {t.notes ? <StickyNote className="h-3.5 w-3.5" aria-label={ctx.t('tasks:indicator.notes')} /> : null}
        {t.constraintType !== 'asSoonAsPossible' && t.constraintType !== 'asLateAsPossible' ? (
          <Lock className="h-3.5 w-3.5" aria-label={ctx.t('tasks:indicator.constraint', { type: ctx.t(`tasks:constraint.${t.constraintType}`) })} />
        ) : null}
        {t.milestone ? <Diamond className="h-3.5 w-3.5" aria-label={ctx.t('tasks:indicator.milestone')} /> : null}
        {t.overallocated ? <UserRoundX className="h-3.5 w-3.5 text-danger" aria-label={ctx.t('resources:indicator.overallocatedResource')} /> : null}
      </span>
    ),
  },
  { key: 'wbs', width: 80, cell: (t) => t.wbs ?? '' },
  { key: 'name', width: 360, editor: 'text', editable: () => true, cell: (t) => t.name, editValue: (t) => t.name, commit: (t, v) => commitName(t.uid, v) },
  {
    key: 'duration',
    width: 90,
    align: 'right',
    editor: 'text',
    editable: notSummary,
    cell: (t, ctx) => fmtDuration(t.duration, ctx.locale, ctx.doc.project, t.estimated),
    editValue: (t, ctx) => fmtDuration(t.duration, ctx.locale, ctx.doc.project, t.estimated),
    commit: (t, v) => commitDuration(t.uid, v),
  },
  { key: 'start', width: 100, editor: 'date', editable: notSummary, cell: (t, ctx) => fmtDate(t.start, ctx.locale), editValue: (t) => toDateInput(t.start), commit: (t, v) => commitStart(t.uid, v) },
  { key: 'finish', width: 100, editor: 'date', editable: notSummary, cell: (t, ctx) => fmtDate(t.finish, ctx.locale), editValue: (t) => toDateInput(t.finish), commit: (t, v) => commitFinish(t.uid, v) },
  {
    key: 'predecessors',
    width: 140,
    editor: 'text',
    editable: (t) => !t.blank,
    cell: (t, ctx) => ctx.preds.get(t.uid) ?? '',
    editValue: (t, ctx) => ctx.preds.get(t.uid) ?? '',
    commit: (t, v) => commitPredecessors(t.uid, v),
  },
  {
    key: 'resources',
    width: 200,
    editor: 'text',
    editable: notSummary,
    cell: (t, ctx) => ctx.res.get(t.uid) ?? '',
    editValue: (t, ctx) => ctx.res.get(t.uid) ?? '',
    commit: (t, v) => commitResourceNames(t.uid, v),
  },
  {
    key: 'percentComplete',
    width: 80,
    align: 'right',
    editor: 'number',
    editable: notSummary,
    cell: (t, ctx) => (t.blank ? '' : fmtPercent(t.percentComplete, ctx.locale)),
    editValue: (t) => String(t.percentComplete),
    commit: (t, v) => commitPercent(t.uid, v),
  },
  { key: 'work', width: 80, align: 'right', cell: (t, ctx) => (t.blank || !t.work || t.work.minutes === 0 ? '' : fmtWork(t.work, ctx.locale)) },
  { key: 'cost', width: 100, align: 'right', cell: (t, ctx) => (t.blank || !t.cost ? '' : fmtCurrency(t.cost, ctx.locale, ctx.doc.project.currencyCode, ctx.doc.project.currencyDigits)) },
];

export const TABLE_WIDTH = COLUMNS.reduce((w, c) => w + c.width, 0);

interface Editing {
  uid: number;
  column: ColumnKey;
  value: string;
}

export interface TaskTableProps {
  rows: Task[];
  scrollTop: number;
  onScrollTop: (top: number) => void;
  onOpenTask?: (uid: number) => void;
}

export const TaskTable = ({ rows, scrollTop, onScrollTop, onOpenTask }: TaskTableProps) => {
  const { t } = useTranslation();
  const { doc, version } = useSession();
  const ui = useUi();
  const locale = currentLocale();
  const ctx = useMemo<Ctx>(
    () => ({
      doc,
      locale,
      res: resourceTexts(doc, (v) => fmtNumber(v, locale, { maximumFractionDigits: 2 })),
      preds: predecessorTexts(doc, locale, { FS: t('tasks:relation.FS'), SS: t('tasks:relation.SS'), FF: t('tasks:relation.FF'), SF: t('tasks:relation.SF') }),
      t: (k, o) => t(k, o),
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [doc, locale, version, t],
  );
  const bodyRef = useRef<HTMLDivElement>(null);
  const headerRef = useRef<HTMLDivElement>(null);
  const virtualizer = useVirtualizer({ count: rows.length, getScrollElement: () => bodyRef.current, estimateSize: () => ROW_HEIGHT, overscan: 20 });
  const [editing, setEditing] = useState<Editing | null>(null);
  const [column, setColumn] = useState<ColumnKey>('name');
  const [menu, setMenu] = useState<RowMenuState | null>(null);
  const selected = useMemo(() => new Set(ui.selectedUids), [ui.selectedUids]);
  const visibleUids = useMemo(() => rows.map((r) => r.uid), [rows]);
  const selectedIndex = rows.findIndex((r) => r.uid === ui.selectedUid);

  // Controlled vertical scroll (shared with the Gantt).
  useLayoutEffect(() => {
    const el = bodyRef.current;
    if (el && Math.abs(el.scrollTop - scrollTop) > 1) el.scrollTop = scrollTop;
  }, [scrollTop]);

  // Editor requested from outside (new task inserted).
  useEffect(() => {
    if (!ui.editRequest) return;
    const task = rows.find((r) => r.uid === ui.editRequest!.uid);
    if (task) {
      setColumn('name');
      setEditing({ uid: task.uid, column: 'name', value: task.name });
    }
    setUi({ editRequest: null });
  }, [ui.editRequest, rows]);

  const startEditing = useCallback(
    (task: Task, col: ColumnKey, initial?: string) => {
      const c = COLUMNS.find((x) => x.key === col);
      if (!c?.editor || (c.editable && !c.editable(task))) return;
      setColumn(col);
      setEditing({ uid: task.uid, column: col, value: initial ?? c.editValue?.(task, ctx) ?? '' });
    },
    [ctx],
  );

  const commitEdit = useCallback(() => {
    if (!editing) return;
    const c = COLUMNS.find((x) => x.key === editing.column);
    const task = doc.tasks.find((x) => x.uid === editing.uid);
    setEditing(null);
    if (!c?.commit || !task) return;
    const current = c.editValue?.(task, ctx) ?? '';
    if (editing.value === current) return;
    const ok = c.commit(task, editing.value);
    if (ok === false) setEditing({ ...editing });
    bodyRef.current?.focus();
  }, [editing, doc, ctx]);

  const moveSelection = (delta: number, extend: boolean) => {
    const fromIndex = rows.findIndex((r) => r.uid === getUi().selectedUid);
    const next = Math.min(rows.length - 1, Math.max(0, (fromIndex < 0 ? 0 : fromIndex) + delta));
    const row = rows[next];
    if (!row) return;
    if (extend) selectRange(row.uid, visibleUids);
    else selectOnly(row.uid);
    virtualizer.scrollToIndex(next);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (editing) return;
    // Read the selection from the store, not the render closure: a click and a key press can
    // arrive before React has re-rendered.
    const liveIndex = rows.findIndex((r) => r.uid === getUi().selectedUid);
    const current = liveIndex >= 0 ? rows[liveIndex] : undefined;
    const colIndex = COLUMNS.findIndex((c) => c.key === column);
    const alt = e.altKey && e.shiftKey;
    switch (e.key) {
      case 'ArrowDown':
        e.preventDefault();
        moveSelection(1, e.shiftKey);
        return;
      case 'ArrowUp':
        e.preventDefault();
        moveSelection(-1, e.shiftKey);
        return;
      case 'PageDown':
        e.preventDefault();
        moveSelection(20, e.shiftKey);
        return;
      case 'PageUp':
        e.preventDefault();
        moveSelection(-20, e.shiftKey);
        return;
      case 'Home':
        e.preventDefault();
        moveSelection(-rows.length, e.shiftKey);
        return;
      case 'End':
        e.preventDefault();
        moveSelection(rows.length, e.shiftKey);
        return;
      case 'ArrowRight':
        e.preventDefault();
        if (alt) indentSelected();
        else if (e.ctrlKey || e.metaKey) {
          if (current?.summary && !current.expanded) session.update(t('edit.expand'), setTaskExpanded(current.uid, true));
        } else setColumn(COLUMNS[Math.min(COLUMNS.length - 1, colIndex + 1)]!.key);
        return;
      case 'ArrowLeft':
        e.preventDefault();
        if (alt) outdentSelected();
        else if (e.ctrlKey || e.metaKey) {
          if (current?.summary && current.expanded) session.update(t('edit.collapse'), setTaskExpanded(current.uid, false));
        } else setColumn(COLUMNS[Math.max(0, colIndex - 1)]!.key);
        return;
      case 'Tab':
        e.preventDefault();
        setColumn(COLUMNS[(colIndex + (e.shiftKey ? COLUMNS.length - 1 : 1)) % COLUMNS.length]!.key);
        return;
      case 'Enter':
      case 'F2':
        e.preventDefault();
        if (current) startEditing(current, column);
        return;
      case 'Insert':
        e.preventDefault();
        insertTaskAbove();
        return;
      case 'Delete':
      case 'Backspace':
        if (e.key === 'Backspace' && !(e.metaKey || e.ctrlKey)) return;
        e.preventDefault();
        deleteSelected();
        return;
      case ' ':
        if (current?.summary) {
          e.preventDefault();
          session.update(current.expanded ? t('edit.collapse') : t('edit.expand'), setTaskExpanded(current.uid, !current.expanded));
        }
        return;
      default:
        break;
    }
    // Typing a printable character starts editing the current cell with that character.
    if (current && e.key.length === 1 && !e.metaKey && !e.ctrlKey && !e.altKey) {
      const c = COLUMNS.find((x) => x.key === column);
      if (c?.editor === 'date') return;
      e.preventDefault();
      startEditing(current, column, e.key);
    }
  };

  const onRowMouseDown = (e: React.MouseEvent, task: Task, col: ColumnKey) => {
    if (e.button === 2 && selected.has(task.uid)) return; // keep a multi-selection for the context menu
    if (e.shiftKey) selectRange(task.uid, visibleUids);
    else if (e.metaKey || e.ctrlKey) selectToggle(task.uid);
    else selectOnly(task.uid);
    if (col !== 'id' && col !== 'indicators') setColumn(col);
  };

  return (
    <div className="flex h-full flex-col text-[13px]">
      <div className="shrink-0 overflow-hidden border-b bg-surface-2" style={{ height: ROW_HEIGHT + 1 }}>
        <div ref={headerRef} className="flex" style={{ width: TABLE_WIDTH }}>
          {COLUMNS.map((c) => (
            <div key={c.key} className="grid-cell grid-row font-medium text-fg-muted" style={{ width: c.width, textAlign: c.align ?? 'left' }}>
              {t(`tasks:column.${c.key}`)}
            </div>
          ))}
        </div>
      </div>
      <div
        ref={bodyRef}
        role="grid"
        aria-rowcount={rows.length}
        aria-label={t('tasks:column.name')}
        aria-multiselectable
        className="relative flex-1 overflow-auto outline-none"
        tabIndex={0}
        onKeyDown={onKeyDown}
        onScroll={(e) => {
          if (headerRef.current) headerRef.current.style.transform = `translateX(-${e.currentTarget.scrollLeft}px)`;
          onScrollTop(e.currentTarget.scrollTop);
        }}
        onMouseDown={(e) => {
          const cell = (e.target as HTMLElement).closest<HTMLElement>('[data-col]');
          const rowEl = (e.target as HTMLElement).closest<HTMLElement>('[data-uid]');
          if (!rowEl) return;
          const task = rows.find((r) => r.uid === Number(rowEl.dataset.uid));
          if (task && !(editing && editing.uid === task.uid)) {
            onRowMouseDown(e, task, (cell?.dataset.col as ColumnKey | undefined) ?? 'name');
            // Keep keyboard focus on the grid even when the click lands on a child that is focusable.
            if (document.activeElement !== bodyRef.current && !(e.target as HTMLElement).closest('input')) bodyRef.current?.focus();
          }
        }}
        onContextMenu={(e) => {
          const rowEl = (e.target as HTMLElement).closest<HTMLElement>('[data-uid]');
          if (!rowEl) return;
          e.preventDefault();
          const uid = Number(rowEl.dataset.uid);
          if (!selected.has(uid)) selectOnly(uid);
          setMenu({ uid, x: e.clientX, y: e.clientY });
        }}
        onDoubleClick={(e) => {
          const cell = (e.target as HTMLElement).closest<HTMLElement>('[data-col]');
          const rowEl = (e.target as HTMLElement).closest<HTMLElement>('[data-uid]');
          const task = rowEl ? rows.find((r) => r.uid === Number(rowEl.dataset.uid)) : undefined;
          if (!task || !cell) return;
          const col = cell.dataset.col as ColumnKey;
          const def = COLUMNS.find((x) => x.key === col);
          if (def?.editor) startEditing(task, col);
          else onOpenTask?.(task.uid);
        }}
      >
        <div style={{ height: virtualizer.getTotalSize(), width: TABLE_WIDTH, position: 'relative' }}>
          {virtualizer.getVirtualItems().map((item) => {
            const task = rows[item.index]!;
            const isSelected = selected.has(task.uid);
            const isFocused = task.uid === ui.selectedUid;
            return (
              <div
                key={task.uid}
                role="row"
                aria-selected={isSelected}
                data-uid={task.uid}
                className={cn('absolute left-0 top-0 flex grid-row', isSelected ? 'bg-accent-soft/60 dark:bg-accent-soft/30' : item.index % 2 ? 'bg-surface' : 'bg-bg', !task.active && 'text-fg-subtle line-through')}
                style={{ transform: `translateY(${item.start}px)`, width: TABLE_WIDTH }}
              >
                {COLUMNS.map((c) => {
                  const isEditing = editing?.uid === task.uid && editing.column === c.key;
                  const cursor = isFocused && column === c.key;
                  const common = cn('grid-cell grid-row', cursor && 'ring-1 ring-inset ring-accent', c.key === 'name' && 'flex items-center gap-1', c.key === 'name' && task.summary && 'font-semibold', task.critical && c.key === 'name' && 'text-danger');
                  const style = c.key === 'name' ? { width: c.width, paddingLeft: 6 + Math.max(0, task.outlineLevel - 1) * INDENT } : { width: c.width, textAlign: c.align ?? 'left' };
                  return (
                    <div key={c.key} role="gridcell" data-col={c.key} className={common} style={style}>
                      {c.key === 'name' ? (
                        task.summary ? (
                          <button
                            type="button"
                            className="flex h-4 w-4 shrink-0 items-center justify-center rounded text-fg-muted hover:bg-border"
                            aria-label={task.expanded ? t('edit.collapse') : t('edit.expand')}
                            onMouseDown={(e) => e.stopPropagation()}
                            onClick={(e) => {
                              e.stopPropagation();
                              session.update(task.expanded ? t('edit.collapse') : t('edit.expand'), setTaskExpanded(task.uid, !task.expanded));
                            }}
                          >
                            {task.expanded ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
                          </button>
                        ) : (
                          <span className="w-4 shrink-0" />
                        )
                      ) : null}
                      {isEditing ? (
                        <input
                          className="h-6 w-full rounded border border-focus bg-surface px-1 text-[13px] outline-none"
                          type={c.editor === 'date' ? 'date' : 'text'}
                          inputMode={c.editor === 'number' ? 'decimal' : undefined}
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
                              if (c.key === 'name' && selectedIndex >= 0) moveSelection(1, false);
                            } else if (e.key === 'Escape') {
                              setEditing(null);
                              bodyRef.current?.focus();
                            } else if (e.key === 'Tab') {
                              e.preventDefault();
                              commitEdit();
                              const i = COLUMNS.findIndex((x) => x.key === c.key);
                              setColumn(COLUMNS[(i + (e.shiftKey ? COLUMNS.length - 1 : 1)) % COLUMNS.length]!.key);
                            }
                          }}
                        />
                      ) : c.key === 'name' ? (
                        <span className="truncate">{task.name}</span>
                      ) : (
                        c.cell(task, ctx)
                      )}
                    </div>
                  );
                })}
              </div>
            );
          })}
        </div>
      </div>
      {menu ? <RowContextMenu menu={menu} onClose={() => setMenu(null)} onOpenTask={(uid) => onOpenTask?.(uid)} /> : null}
    </div>
  );
};

export { localDateTimeToDate };
