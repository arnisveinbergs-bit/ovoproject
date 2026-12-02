import { appendTaskAfter, insertTask, setTaskExpanded, type ColumnConfig, type DisplayRow, type ProjectDocument, type Task } from '@ovoproject/core';
import { fmtCurrency, fmtDate, fmtDuration, fmtNumber, fmtPercent, fmtWork, localDateTimeToDate } from '@ovoproject/shared';
import { useVirtualizer } from '@tanstack/react-virtual';
import { ChevronDown, ChevronRight, Diamond, Lock, StickyNote, UserRoundX } from 'lucide-react';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ClipboardEvent, type KeyboardEvent, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { deleteSelected, indentSelected, insertTaskAbove, outdentSelected, selectedUids } from '@/app/actions';
import { cellTextContext, taskCellText } from '@/app/cell-text';
import { toast } from 'sonner';
import { fieldLabel } from '@/app/field-labels';
import { predecessorTexts, resourceTexts } from '@/app/predecessors';
import { getUi, selectOnly, selectRange, selectToggle, session, setUi, toggleGroup, updateTable, useSession, useUi } from '@/app/store';
import { columnFor, defaultColumns, type CellCtx, type TaskColumn } from '@/app/table-columns';
import { currentLocale } from '@/lib/i18n';
import { cn } from '@/lib/cn';
import { HeaderMenu, type HeaderMenuState } from './tableui/HeaderMenu';
import { CellPicker, type CellPickerKind } from './tableui/CellPicker';
import { RowContextMenu, type RowMenuState } from './RowContextMenu';

export const ROW_HEIGHT = 28;
const INDENT = 16;

interface Editing {
  uid: number;
  column: string;
  value: string;
}

export interface TaskTableProps {
  rows: DisplayRow[];
  /** View key whose table settings (columns, …) this table shows. */
  view: string;
  scrollTop: number;
  onScrollTop: (top: number) => void;
  onOpenTask?: (uid: number) => void;
  /** Open the column picker / field settings dialogs (provided by the plan view). */
  onInsertColumn?: (atIndex: number) => void;
  onFieldSettings?: (field: string) => void;
}

const Indicators = ({ t: task, ctx }: { t: Task; ctx: CellCtx }) => (
  <span className="inline-flex items-center gap-0.5 text-fg-muted">
    {task.notes ? <StickyNote className="h-3.5 w-3.5" aria-label={ctx.t('tasks:indicator.notes')} /> : null}
    {task.constraintType !== 'asSoonAsPossible' && task.constraintType !== 'asLateAsPossible' ? (
      <Lock className="h-3.5 w-3.5" aria-label={ctx.t('tasks:indicator.constraint', { type: ctx.t(`tasks:constraint.${task.constraintType}`) })} />
    ) : null}
    {task.milestone ? <Diamond className="h-3.5 w-3.5" aria-label={ctx.t('tasks:indicator.milestone')} /> : null}
    {task.overallocated ? <UserRoundX className="h-3.5 w-3.5 text-danger" aria-label={ctx.t('resources:indicator.overallocatedResource')} /> : null}
  </span>
);

/** Text of a group header cell for a column (roll-ups for dates/work/cost/percent, label in the name column). */
const groupCell = (row: Extract<DisplayRow, { kind: 'group' }>, col: string, ctx: CellCtx, doc: ProjectDocument, label: string): ReactNode => {
  switch (col) {
    case 'name':
      return label;
    case 'start':
      return fmtDate(row.start, ctx.locale);
    case 'finish':
      return fmtDate(row.finish, ctx.locale);
    case 'work':
      return row.workMinutes ? fmtWork({ minutes: row.workMinutes, unit: 'h' }, ctx.locale) : '';
    case 'cost':
      return row.cost ? fmtCurrency(row.cost, ctx.locale, doc.project.currencyCode, doc.project.currencyDigits) : '';
    case 'percentComplete':
      return fmtPercent(row.percentComplete, ctx.locale);
    case 'id':
      return row.count;
    default:
      return '';
  }
};

export const TaskTable = ({ rows, view, scrollTop, onScrollTop, onOpenTask, onInsertColumn, onFieldSettings }: TaskTableProps) => {
  const { t } = useTranslation();
  const { doc, version } = useSession();
  const ui = useUi();
  const locale = currentLocale();
  const configs: ColumnConfig[] = useMemo(() => {
    const saved = ui.tables[view]?.columns;
    return saved && saved.length ? saved : defaultColumns(view);
  }, [ui.tables, view]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const columns = useMemo(() => configs.map((c) => columnFor(c.field, c.width)).filter((c): c is TaskColumn => c !== null), [configs, doc.customFields]);
  const totalWidth = columns.reduce((w, c) => w + c.width, 0);
  const ctx = useMemo<CellCtx>(
    () => ({
      doc,
      locale,
      res: resourceTexts(doc, (v) => fmtNumber(v, locale, { maximumFractionDigits: 2 })),
      preds: predecessorTexts(doc, locale, { FS: t('tasks:relation.FS'), SS: t('tasks:relation.SS'), FF: t('tasks:relation.FF'), SF: t('tasks:relation.SF') }),
      baselineIndex: ui.baselineIndex,
      t: (k, o) => t(k, o),
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [doc, locale, version, t, ui.baselineIndex],
  );
  const bodyRef = useRef<HTMLDivElement>(null);
  const headerRef = useRef<HTMLDivElement>(null);
  const virtualizer = useVirtualizer({ count: rows.length, getScrollElement: () => bodyRef.current, estimateSize: () => ROW_HEIGHT, overscan: 20 });
  const [editing, setEditing] = useState<Editing | null>(null);
  const [column, setColumn] = useState<string>('name');
  // Checklist dropdown under the "Predecessors" / "Resource names" cell being edited.
  const pickerRef = useRef<HTMLDivElement>(null);
  const [pickerAnchor, setPickerAnchor] = useState<DOMRect | null>(null);
  const pickerKind: CellPickerKind | null = editing?.column === 'predecessors' ? 'predecessors' : editing?.column === 'resources' ? 'resources' : null;
  useLayoutEffect(() => {
    if (!editing || !pickerKind) {
      setPickerAnchor(null);
      return;
    }
    const el = bodyRef.current?.querySelector<HTMLElement>(`[data-uid="${editing.uid}"] [data-col="${editing.column}"]`);
    setPickerAnchor(el ? el.getBoundingClientRect() : null);
  }, [editing?.uid, editing?.column, pickerKind]); // eslint-disable-line react-hooks/exhaustive-deps
  const [menu, setMenu] = useState<RowMenuState | null>(null);
  const [headerMenu, setHeaderMenu] = useState<HeaderMenuState | null>(null);
  const selected = useMemo(() => new Set(ui.selectedUids), [ui.selectedUids]);
  const taskRows = useMemo(() => rows.filter((r): r is Extract<DisplayRow, { kind: 'task' }> => r.kind === 'task'), [rows]);
  const visibleUids = useMemo(() => taskRows.map((r) => r.task.uid), [taskRows]);
  const groupLabel = (row: Extract<DisplayRow, { kind: 'group' }>) => {
    const field = fieldLabel(doc, row.field);
    let value: string;
    if (row.value === null) value = t('tableui:group.empty');
    else if (typeof row.value === 'object') value = fmtDuration(row.value, locale, doc.project);
    else if (typeof row.value === 'boolean') value = row.value ? t('tableui:field.yes') : t('tableui:field.no');
    else if (typeof row.value === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(row.value)) value = fmtDate(row.value, locale);
    else value = String(row.value);
    return t('tableui:group.label', { field, value });
  };

  useLayoutEffect(() => {
    const el = bodyRef.current;
    if (el && Math.abs(el.scrollTop - scrollTop) > 1) el.scrollTop = scrollTop;
  }, [scrollTop]);

  useEffect(() => {
    if (!ui.editRequest || ui.editRequest.column.startsWith('resource:')) return;
    const row = taskRows.find((r) => r.task.uid === ui.editRequest!.uid);
    if (row) {
      setColumn('name');
      setEditing({ uid: row.task.uid, column: 'name', value: row.task.name });
    }
    setUi({ editRequest: null });
  }, [ui.editRequest, taskRows]);

  const startEditing = useCallback(
    (task: Task, col: string, initial?: string) => {
      const c = columns.find((x) => x.key === col);
      if (!c?.editor || (c.editable && !c.editable(task))) return;
      setColumn(col);
      if (c.editor === 'flag') {
        c.commit?.(task, c.editValue?.(task, ctx) === '1' ? '' : '1');
        return;
      }
      setEditing({ uid: task.uid, column: col, value: initial ?? c.editValue?.(task, ctx) ?? '' });
    },
    [columns, ctx],
  );

  const commitEdit = useCallback(() => {
    if (!editing) return;
    const c = columns.find((x) => x.key === editing.column);
    const task = doc.tasks.find((x) => x.uid === editing.uid);
    setEditing(null);
    if (!c?.commit || !task) return;
    const current = c.editValue?.(task, ctx) ?? '';
    if (editing.value === current) return;
    const ok = c.commit(task, editing.value);
    if (ok === false) setEditing({ ...editing });
    bodyRef.current?.focus();
  }, [editing, doc, ctx, columns]);

  const rowIndexOfUid = (uid: number | null) => rows.findIndex((r) => r.kind === 'task' && r.task.uid === uid);

  const moveSelection = (delta: number, extend: boolean) => {
    const from = rowIndexOfUid(getUi().selectedUid);
    let next = Math.min(rows.length - 1, Math.max(0, (from < 0 ? 0 : from) + delta));
    // Skip group headers in the direction of travel.
    while (rows[next] && rows[next]!.kind !== 'task' && next > 0 && next < rows.length - 1) next += delta > 0 ? 1 : -1;
    const row = rows[next];
    if (!row || row.kind !== 'task') return;
    if (extend) selectRange(row.task.uid, visibleUids);
    else selectOnly(row.task.uid);
    virtualizer.scrollToIndex(next);
  };

  /** Cmd/Ctrl+C: selected rows as tab-separated text of the visible columns (Excel-friendly). */
  const onCopy = (e: ClipboardEvent<HTMLDivElement>) => {
    if (editing || (e.target as HTMLElement).tagName === 'INPUT') return;
    const sel = new Set(selectedUids());
    const picked = taskRows.filter((r) => sel.has(r.task.uid));
    if (!picked.length) return;
    e.preventDefault();
    const textCtx = cellTextContext(doc, locale, ui.baselineIndex);
    const cols = columns.filter((c) => c.key !== 'indicators');
    const text = picked.map((r) => cols.map((c) => taskCellText(r.task, c.key, textCtx).replace(/[\t\r\n]+/g, ' ')).join('\t')).join('\n');
    e.clipboardData.setData('text/plain', text);
    toast.message(t('output:clipboard.copied', { count: picked.length }));
  };

  /** Cmd/Ctrl+V: tab-separated rows from the selected row and column on; new rows are appended. */
  const onPaste = (e: ClipboardEvent<HTMLDivElement>) => {
    if (editing || (e.target as HTMLElement).tagName === 'INPUT') return;
    const text = e.clipboardData.getData('text/plain');
    if (!text.trim()) return;
    e.preventDefault();
    const lines = text.replace(/\r\n?/g, '\n').split('\n');
    while (lines.length && !lines[lines.length - 1]!.trim()) lines.pop();
    const cells = lines.map((l) => l.split('\t'));
    const startRow = Math.max(0, taskRows.findIndex((r) => r.task.uid === getUi().selectedUid));
    const colStart = Math.max(0, columns.findIndex((c) => c.key === column));
    const targets = columns.slice(colStart).filter((c) => c.key !== 'indicators');
    let written = 0;
    let failed = 0;
    let rowsTouched = 0;
    session.batch(t('output:clipboard.undo'), () => {
      let lastUid = taskRows[Math.min(taskRows.length - 1, startRow + cells.length - 1)]?.task.uid ?? null;
      cells.forEach((line, i) => {
        let target = taskRows[startRow + i]?.task;
        if (!target) {
          let uid = 0;
          session.update(t('edit.insertTask'), (d) => {
            uid = lastUid === null ? insertTask(null, {})(d) : appendTaskAfter(lastUid, {})(d);
          });
          lastUid = uid;
          target = session.doc.tasks.find((x) => x.uid === uid);
          if (!target) return;
        }
        rowsTouched++;
        line.forEach((value, j) => {
          const c = targets[j];
          if (!c?.commit) return;
          const fresh = session.doc.tasks.find((x) => x.uid === target!.uid)!;
          if (c.editable && !c.editable(fresh)) return;
          const ok = c.commit(fresh, value.trim());
          if (ok === false) failed++;
          else written++;
        });
      });
    });
    toast.message(t('output:clipboard.pasted', { cells: written, rows: rowsTouched }));
    if (failed) toast.error(t('output:clipboard.pasteErrors', { count: failed }));
  };

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (editing) return;
    const liveIndex = rowIndexOfUid(getUi().selectedUid);
    const current = liveIndex >= 0 ? (rows[liveIndex] as Extract<DisplayRow, { kind: 'task' }>).task : undefined;
    const colIndex = columns.findIndex((c) => c.key === column);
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
        } else setColumn(columns[Math.min(columns.length - 1, colIndex + 1)]!.key);
        return;
      case 'ArrowLeft':
        e.preventDefault();
        if (alt) outdentSelected();
        else if (e.ctrlKey || e.metaKey) {
          if (current?.summary && current.expanded) session.update(t('edit.collapse'), setTaskExpanded(current.uid, false));
        } else setColumn(columns[Math.max(0, colIndex - 1)]!.key);
        return;
      case 'Tab':
        e.preventDefault();
        setColumn(columns[(colIndex + (e.shiftKey ? columns.length - 1 : 1)) % columns.length]!.key);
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
    if (current && e.key.length === 1 && !e.metaKey && !e.ctrlKey && !e.altKey) {
      const c = columns.find((x) => x.key === column);
      if (!c?.editor || c.editor === 'date' || c.editor === 'flag' || c.editor === 'select') return;
      e.preventDefault();
      startEditing(current, column, e.key);
    }
  };

  const onRowMouseDown = (e: React.MouseEvent, task: Task, col: string) => {
    if (e.button === 2 && selected.has(task.uid)) return;
    if (e.shiftKey) selectRange(task.uid, visibleUids);
    else if (e.metaKey || e.ctrlKey) selectToggle(task.uid);
    else selectOnly(task.uid);
    if (col !== 'id' && col !== 'indicators') setColumn(col);
  };

  // Column resize by dragging the header's right edge.
  const onResizeDown = (e: React.PointerEvent, index: number) => {
    e.preventDefault();
    e.stopPropagation();
    const startX = e.clientX;
    const startWidth = configs[index]!.width;
    const move = (ev: PointerEvent) => {
      const next = configs.map((c, i) => (i === index ? { ...c, width: Math.max(24, Math.min(1200, startWidth + ev.clientX - startX)) } : c));
      updateTable(view, { columns: next });
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  const cellStyle = (c: TaskColumn, depth: number) => (c.key === 'name' ? { width: c.width, paddingLeft: 6 + depth * INDENT } : { width: c.width, textAlign: c.align ?? 'left' });

  return (
    <div className="flex h-full flex-col text-[13px]">
      <div className="shrink-0 overflow-hidden border-b bg-surface-2" style={{ height: ROW_HEIGHT + 1 }}>
        <div ref={headerRef} className="flex" style={{ width: totalWidth }}>
          {columns.map((c, i) => (
            <div
              key={c.key}
              className="grid-cell grid-row relative font-medium text-fg-muted"
              style={{ width: c.width, textAlign: c.align ?? 'left' }}
              onContextMenu={(e) => {
                e.preventDefault();
                setHeaderMenu({ field: c.key, index: i, x: e.clientX, y: e.clientY });
              }}
              title={fieldLabel(doc, c.key)}
            >
              {c.key === 'indicators' ? t('tasks:column.indicators') : fieldLabel(doc, c.key)}
              <span className="absolute right-0 top-0 h-full w-1.5 cursor-col-resize hover:bg-accent" onPointerDown={(e) => onResizeDown(e, i)} />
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
        onCopy={onCopy}
        onPaste={onPaste}
        onScroll={(e) => {
          if (headerRef.current) headerRef.current.style.transform = `translateX(-${e.currentTarget.scrollLeft}px)`;
          onScrollTop(e.currentTarget.scrollTop);
        }}
        onMouseDown={(e) => {
          const cell = (e.target as HTMLElement).closest<HTMLElement>('[data-col]');
          const rowEl = (e.target as HTMLElement).closest<HTMLElement>('[data-uid]');
          if (!rowEl) return;
          const task = taskRows.find((r) => r.task.uid === Number(rowEl.dataset.uid))?.task;
          if (task && !(editing && editing.uid === task.uid)) {
            onRowMouseDown(e, task, cell?.dataset.col ?? 'name');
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
          const task = rowEl ? taskRows.find((r) => r.task.uid === Number(rowEl.dataset.uid))?.task : undefined;
          if (!task || !cell) return;
          const col = cell.dataset.col!;
          const def = columns.find((x) => x.key === col);
          if (def?.editor) startEditing(task, col);
          else onOpenTask?.(task.uid);
        }}
      >
        <div style={{ height: virtualizer.getTotalSize(), width: totalWidth, position: 'relative' }}>
          {virtualizer.getVirtualItems().map((item) => {
            const row = rows[item.index]!;
            if (row.kind === 'group') {
              return (
                <div key={row.key} role="row" className="absolute left-0 top-0 flex grid-row bg-surface-2 font-semibold" style={{ transform: `translateY(${item.start}px)`, width: totalWidth }}>
                  {columns.map((c) => (
                    <div key={c.key} role="gridcell" data-col={c.key} className={cn('grid-cell grid-row', c.key === 'name' && 'flex items-center gap-1')} style={cellStyle(c, 0)}>
                      {c.key === 'name' ? (
                        <>
                          <button type="button" className="flex h-4 w-4 shrink-0 items-center justify-center rounded text-fg-muted hover:bg-border" aria-label={row.expanded ? t('edit.collapse') : t('edit.expand')} onClick={() => toggleGroup(row.key)}>
                            {row.expanded ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
                          </button>
                          <span className="truncate">{groupLabel(row)}</span>
                        </>
                      ) : (
                        groupCell(row, c.key, ctx, doc, groupLabel(row))
                      )}
                    </div>
                  ))}
                </div>
              );
            }
            const task = row.task;
            const isSelected = selected.has(task.uid);
            const isFocused = task.uid === ui.selectedUid;
            const fmt = ui.taskFormats[String(task.uid)];
            return (
              <div
                key={task.uid}
                role="row"
                aria-selected={isSelected}
                data-uid={task.uid}
                className={cn('absolute left-0 top-0 flex grid-row', isSelected ? 'bg-accent-soft/60 dark:bg-accent-soft/30' : item.index % 2 ? 'bg-surface' : 'bg-bg', !task.active && 'text-fg-subtle line-through', fmt?.bold && 'font-semibold', fmt?.italic && 'italic', fmt?.underline && 'underline', fmt?.strike && 'line-through')}
                style={{ transform: `translateY(${item.start}px)`, width: totalWidth, ...(fmt?.background && !isSelected ? { backgroundColor: fmt.background } : {}), ...(fmt?.color ? { color: fmt.color } : {}) }}
              >
                {columns.map((c) => {
                  const isEditing = editing?.uid === task.uid && editing.column === c.key;
                  const cursor = isFocused && column === c.key;
                  const common = cn('grid-cell grid-row', cursor && 'ring-1 ring-inset ring-accent', c.key === 'name' && 'flex items-center gap-1', c.key === 'name' && task.summary && 'font-semibold', task.critical && ui.showCritical && c.key === 'name' && 'text-danger');
                  return (
                    <div key={c.key} role="gridcell" data-col={c.key} className={common} style={cellStyle(c, row.depth)}>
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
                      {isEditing && c.editor === 'select' ? (
                        <select
                          className="h-6 w-full rounded border border-focus bg-surface text-[13px] outline-none"
                          // eslint-disable-next-line jsx-a11y/no-autofocus
                          autoFocus
                          value={editing.value}
                          onChange={(e) => {
                            const value = e.target.value;
                            setEditing(null);
                            c.commit?.(task, value);
                            bodyRef.current?.focus();
                          }}
                          onBlur={() => setEditing(null)}
                          onKeyDown={(e) => {
                            e.stopPropagation();
                            if (e.key === 'Escape') setEditing(null);
                          }}
                        >
                          {(c.options?.(ctx) ?? []).map((o) => (
                            <option key={o.value} value={o.value}>
                              {o.label}
                            </option>
                          ))}
                        </select>
                      ) : isEditing ? (
                        <input
                          className="h-6 w-full rounded border border-focus bg-surface px-1 text-[13px] outline-none"
                          type={c.editor === 'date' ? 'date' : 'text'}
                          inputMode={c.editor === 'number' ? 'decimal' : undefined}
                          data-cell-editor=""
                          // eslint-disable-next-line jsx-a11y/no-autofocus
                          autoFocus
                          onFocus={(e) => e.currentTarget.select()}
                          value={editing.value}
                          onChange={(e) => setEditing({ ...editing, value: e.target.value })}
                          onBlur={(e) => {
                            // Moving into the checklist dropdown keeps the cell in edit mode.
                            if (e.relatedTarget && pickerRef.current?.contains(e.relatedTarget as Node)) return;
                            commitEdit();
                          }}
                          onKeyDown={(e) => {
                            e.stopPropagation();
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              commitEdit();
                              if (c.key === 'name') moveSelection(1, false);
                            } else if (e.key === 'Escape') {
                              setEditing(null);
                              bodyRef.current?.focus();
                            } else if (e.key === 'Tab') {
                              e.preventDefault();
                              commitEdit();
                              const i = columns.findIndex((x) => x.key === c.key);
                              setColumn(columns[(i + (e.shiftKey ? columns.length - 1 : 1)) % columns.length]!.key);
                            }
                          }}
                        />
                      ) : c.key === 'name' ? (
                        <span className="truncate">{task.name}</span>
                      ) : c.key === 'indicators' ? (
                        <Indicators t={task} ctx={ctx} />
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
      {editing && pickerKind && pickerAnchor ? (
        <CellPicker
          kind={pickerKind}
          task={doc.tasks.find((x) => x.uid === editing.uid)!}
          doc={doc}
          anchor={pickerAnchor}
          containerRef={pickerRef}
          onChanged={(text) => setEditing((e) => (e ? { ...e, value: text } : e))}
          onBlurOutside={commitEdit}
          onEscape={() => {
            setEditing(null);
            bodyRef.current?.focus();
          }}
        />
      ) : null}
      {menu ? <RowContextMenu menu={menu} onClose={() => setMenu(null)} onOpenTask={(uid) => onOpenTask?.(uid)} /> : null}
      {headerMenu ? (
        <HeaderMenu
          menu={headerMenu}
          onClose={() => setHeaderMenu(null)}
          onInsert={() => onInsertColumn?.(headerMenu.index)}
          onHide={() => updateTable(view, { columns: configs.filter((_c, i) => i !== headerMenu.index) })}
          onSettings={() => onFieldSettings?.(headerMenu.field)}
          canSettings={!!headerMenu.field.match(/^(text|number|date|flag|cost|duration|start|finish|outlineCode)\d+$/)}
        />
      ) : null}
    </div>
  );
};

export { localDateTimeToDate };
