import { renameTask, setTaskExpanded, visibleTasks, type ProjectDocument, type Task } from '@ovoproject/core';
import { fmtDate, fmtDuration, fmtPercent } from '@ovoproject/shared';
import { useVirtualizer } from '@tanstack/react-virtual';
import { ChevronDown, ChevronRight, Diamond, Lock, StickyNote } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { predecessorTexts, resourceTexts } from '@/app/predecessors';
import { session, setUi, useSession, useUi } from '@/app/store';
import { currentLocale } from '@/lib/i18n';
import { cn } from '@/lib/cn';

const ROW = 28;
const INDENT = 16;

interface Column {
  key: string;
  width: number;
  align?: 'left' | 'right' | 'center';
  cell: (t: Task, ctx: Ctx) => React.ReactNode;
}

interface Ctx {
  doc: ProjectDocument;
  locale: ReturnType<typeof currentLocale>;
  preds: Map<number, string>;
  res: Map<number, string>;
  t: (k: string, o?: Record<string, unknown>) => string;
}

const columns: Column[] = [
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
      </span>
    ),
  },
  { key: 'wbs', width: 80, cell: (t) => t.wbs ?? '' },
  { key: 'name', width: 360, cell: () => null }, // rendered specially (indent, chevron, editor)
  { key: 'duration', width: 90, align: 'right', cell: (t, ctx) => fmtDuration(t.duration, ctx.locale, ctx.doc.project, t.estimated) },
  { key: 'start', width: 100, cell: (t, ctx) => fmtDate(t.start, ctx.locale) },
  { key: 'finish', width: 100, cell: (t, ctx) => fmtDate(t.finish, ctx.locale) },
  { key: 'predecessors', width: 140, cell: (t, ctx) => ctx.preds.get(t.uid) ?? '' },
  { key: 'resources', width: 200, cell: (t, ctx) => ctx.res.get(t.uid) ?? '' },
  { key: 'percentComplete', width: 80, align: 'right', cell: (t, ctx) => (t.blank ? '' : fmtPercent(t.percentComplete, ctx.locale)) },
];

export const TaskTable = () => {
  const { t } = useTranslation();
  const { doc, version } = useSession();
  const ui = useUi();
  const locale = currentLocale();
  const rows = useMemo(() => visibleTasks(doc.tasks), [doc.tasks]);
  const ctx = useMemo<Ctx>(
    () => ({ doc, locale, preds: predecessorTexts(doc, locale), res: resourceTexts(doc), t: (k, o) => t(k, o) }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [doc, locale, version, t],
  );
  const parentRef = useRef<HTMLDivElement>(null);
  const virtualizer = useVirtualizer({ count: rows.length, getScrollElement: () => parentRef.current, estimateSize: () => ROW, overscan: 20 });
  const [editing, setEditing] = useState<{ uid: number; value: string } | null>(null);
  const totalWidth = columns.reduce((w, c) => w + c.width, 0);

  const selectedIndex = rows.findIndex((r) => r.uid === ui.selectedUid);

  const commitEdit = useCallback(() => {
    if (!editing) return;
    session.update(t('edit.rename'), renameTask(editing.uid, editing.value));
    setEditing(null);
  }, [editing, t]);

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (editing) return;
    const move = (delta: number) => {
      const next = Math.min(rows.length - 1, Math.max(0, (selectedIndex < 0 ? 0 : selectedIndex) + delta));
      const row = rows[next];
      if (row) {
        setUi({ selectedUid: row.uid });
        virtualizer.scrollToIndex(next);
      }
    };
    const current = selectedIndex >= 0 ? rows[selectedIndex] : undefined;
    switch (e.key) {
      case 'ArrowDown':
        e.preventDefault();
        move(1);
        break;
      case 'ArrowUp':
        e.preventDefault();
        move(-1);
        break;
      case 'PageDown':
        e.preventDefault();
        move(20);
        break;
      case 'PageUp':
        e.preventDefault();
        move(-20);
        break;
      case 'Home':
        e.preventDefault();
        move(-rows.length);
        break;
      case 'End':
        e.preventDefault();
        move(rows.length);
        break;
      case 'ArrowRight':
        if (current?.summary && !current.expanded) session.update(t('edit.expand'), setTaskExpanded(current.uid, true));
        break;
      case 'ArrowLeft':
        if (current?.summary && current.expanded) session.update(t('edit.collapse'), setTaskExpanded(current.uid, false));
        break;
      case 'Enter':
      case 'F2':
        if (current) {
          e.preventDefault();
          setEditing({ uid: current.uid, value: current.name });
        }
        break;
      default:
        break;
    }
  };

  useEffect(() => {
    if (selectedIndex >= 0) virtualizer.scrollToIndex(selectedIndex);
    // Only when the selection changes from outside (file open).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ui.selectedUid === null]);

  return (
    <div className="flex h-full flex-col text-[13px]">
      <div className="overflow-hidden border-b bg-surface-2" style={{ paddingRight: 12 }}>
        <div className="flex" style={{ width: totalWidth, transform: `translateX(-${parentRef.current?.scrollLeft ?? 0}px)` }} data-header>
          {columns.map((c) => (
            <div key={c.key} className="grid-cell grid-row font-medium text-fg-muted" style={{ width: c.width, textAlign: c.align ?? 'left' }}>
              {t(`tasks:column.${c.key}`)}
            </div>
          ))}
        </div>
      </div>
      {/* The grid is one focusable region; rows are divs so 5000 of them stay cheap. */}
      <div
        ref={parentRef}
        role="grid"
        aria-rowcount={rows.length}
        aria-label={t('tasks:column.name')}
        className="relative flex-1 overflow-auto outline-none"
        tabIndex={0}
        onKeyDown={onKeyDown}
        onMouseDown={(e) => {
          const uid = (e.target as HTMLElement).closest<HTMLElement>('[data-uid]')?.dataset.uid;
          if (uid !== undefined) setUi({ selectedUid: Number(uid) });
        }}
        onDoubleClick={(e) => {
          const cell = (e.target as HTMLElement).closest<HTMLElement>('[data-name-cell]');
          const uid = cell?.closest<HTMLElement>('[data-uid]')?.dataset.uid;
          const task = uid === undefined ? undefined : rows.find((r) => r.uid === Number(uid));
          if (task) setEditing({ uid: task.uid, value: task.name });
        }}
        onScroll={(e) => {
          const header = (e.currentTarget.parentElement?.querySelector('[data-header]') as HTMLElement | null) ?? null;
          if (header) header.style.transform = `translateX(-${e.currentTarget.scrollLeft}px)`;
        }}
      >
        <div style={{ height: virtualizer.getTotalSize(), width: totalWidth, position: 'relative' }}>
          {virtualizer.getVirtualItems().map((item) => {
            const task = rows[item.index]!;
            const selected = task.uid === ui.selectedUid;
            return (
              <div
                key={task.uid}
                role="row"
                aria-selected={selected}
                data-uid={task.uid}
                className={cn(
                  'absolute left-0 top-0 flex grid-row',
                  selected ? 'bg-accent-soft/60 dark:bg-accent-soft/30' : item.index % 2 ? 'bg-surface' : 'bg-bg',
                  !task.active && 'text-fg-subtle line-through',
                )}
                style={{ transform: `translateY(${item.start}px)`, width: totalWidth }}
              >
                {columns.map((c) =>
                  c.key === 'name' ? (
                    <div
                      key={c.key}
                      role="gridcell"
                      data-name-cell
                      className={cn('grid-cell grid-row flex items-center gap-1', task.summary && 'font-semibold')}
                      style={{ width: c.width, paddingLeft: 6 + Math.max(0, task.outlineLevel - 1) * INDENT }}
                    >
                      {task.summary ? (
                        <button
                          type="button"
                          className="flex h-4 w-4 shrink-0 items-center justify-center rounded text-fg-muted hover:bg-border"
                          aria-label={task.expanded ? t('edit.collapse') : t('edit.expand')}
                          onClick={(e) => {
                            e.stopPropagation();
                            session.update(task.expanded ? t('edit.collapse') : t('edit.expand'), setTaskExpanded(task.uid, !task.expanded));
                          }}
                        >
                          {task.expanded ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
                        </button>
                      ) : (
                        <span className="w-4 shrink-0" />
                      )}
                      {editing?.uid === task.uid ? (
                        <input
                          className="h-6 w-full rounded border border-focus bg-surface px-1 text-[13px] outline-none"
                          // eslint-disable-next-line jsx-a11y/no-autofocus
                          autoFocus
                          onFocus={(e) => e.currentTarget.select()}
                          value={editing.value}
                          onChange={(e) => setEditing({ uid: task.uid, value: e.target.value })}
                          onBlur={commitEdit}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') commitEdit();
                            if (e.key === 'Escape') setEditing(null);
                            e.stopPropagation();
                          }}
                        />
                      ) : (
                        <span className="truncate">{task.name}</span>
                      )}
                    </div>
                  ) : (
                    <div key={c.key} role="gridcell" className="grid-cell grid-row" style={{ width: c.width, textAlign: c.align ?? 'left' }}>
                      {c.cell(task, ctx)}
                    </div>
                  ),
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
