/**
 * Checklist dropdown under an editing "Predecessors" or "Resource names" cell, as in
 * Project Plan 365: every task (or resource) with a checkbox; ticking adds a finish-to-start
 * link (or a 100 % assignment), unticking removes it. Each tick is one undoable edit and the
 * cell text is refreshed, so typing "12SS+2d" in the cell keeps working alongside.
 *
 * Mouse presses inside the list are swallowed (`preventDefault`) so the cell input keeps the
 * focus; only the filter box takes it, and the table treats both as one editing surface.
 */
import {
  addRelation,
  assignResource,
  removeRelation,
  unassignResource,
  type ProjectDocument,
  type Task,
} from '@ovoproject/core';
import { fmtNumber } from '@ovoproject/shared';
import { useEffect, useMemo, useRef, useState, type FocusEvent, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { predecessorTexts, resourceTexts } from '@/app/predecessors';
import { session } from '@/app/store';
import { cn } from '@/lib/cn';
import { currentLocale } from '@/lib/i18n';

export type CellPickerKind = 'predecessors' | 'resources';

export interface CellPickerProps {
  kind: CellPickerKind;
  task: Task;
  doc: ProjectDocument;
  /** Bounding box of the editing cell; the list opens below it (above when there is no room). */
  anchor: DOMRect;
  /** Called after every tick with the cell's new text. */
  onChanged: (text: string) => void;
  /** Focus left the picker for somewhere outside it and the cell. */
  onBlurOutside: () => void;
  /** Escape inside the filter box. */
  onEscape: () => void;
  containerRef: RefObject<HTMLDivElement | null>;
}

const WIDTH = 380;
const MAX_HEIGHT = 320;

interface Item {
  uid: number;
  id: string;
  name: string;
  depth: number;
  summary: boolean;
  checked: boolean;
}

export const CellPicker = (p: CellPickerProps) => {
  const { t } = useTranslation('tableui');
  const locale = currentLocale();
  const [filter, setFilter] = useState('');
  const listRef = useRef<HTMLDivElement>(null);

  const items = useMemo<Item[]>(() => {
    if (p.kind === 'predecessors') {
      const preds = new Set(
        p.doc.relations.filter((r) => r.successorUid === p.task.uid).map((r) => r.predecessorUid),
      );
      return p.doc.tasks
        .filter((x) => !x.blank && x.uid !== p.task.uid)
        .map((x) => ({
          uid: x.uid,
          id: String(x.id),
          name: x.name,
          depth: Math.max(0, x.outlineLevel - 1),
          summary: x.summary,
          checked: preds.has(x.uid),
        }));
    }
    const assigned = new Set(
      p.doc.assignments.filter((a) => a.taskUid === p.task.uid).map((a) => a.resourceUid),
    );
    return p.doc.resources.map((r) => ({
      uid: r.uid,
      id: String(r.id),
      name: r.name,
      depth: 0,
      summary: false,
      checked: assigned.has(r.uid),
    }));
  }, [p.kind, p.doc, p.task.uid]);

  const q = filter.trim().toLowerCase();
  const shown = q ? items.filter((x) => x.id === q || x.name.toLowerCase().includes(q)) : items;

  // Open scrolled to the task being edited (its neighbour above) or to the first ticked item.
  const focusUid = useMemo(() => {
    if (p.kind === 'resources') return items.find((x) => x.checked)?.uid ?? null;
    const i = p.doc.tasks.findIndex((x) => x.uid === p.task.uid);
    for (let j = i - 1; j >= 0; j--) if (!p.doc.tasks[j]!.blank) return p.doc.tasks[j]!.uid;
    return null;
  }, [p.kind, p.doc.tasks, p.task.uid, items]);
  useEffect(() => {
    if (focusUid === null) return;
    listRef.current
      ?.querySelector<HTMLElement>(`[data-uid="${focusUid}"]`)
      ?.scrollIntoView?.({ block: 'center' });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const newText = (): string =>
    p.kind === 'predecessors'
      ? (predecessorTexts(session.doc, locale, {
          FS: t('tasks:relation.FS'),
          SS: t('tasks:relation.SS'),
          FF: t('tasks:relation.FF'),
          SF: t('tasks:relation.SF'),
        }).get(p.task.uid) ?? '')
      : (resourceTexts(session.doc, (v) => fmtNumber(v, locale, { maximumFractionDigits: 2 })).get(
          p.task.uid,
        ) ?? '');

  const toggle = (item: Item) => {
    try {
      if (p.kind === 'predecessors') {
        if (item.checked)
          session.update(t('common:edit.removeLink'), removeRelation(item.uid, p.task.uid));
        else session.update(t('common:edit.addLink'), addRelation(item.uid, p.task.uid));
      } else if (item.checked)
        session.update(t('resources:edit.unassign'), unassignResource(p.task.uid, item.uid));
      else
        // assignResource returns the new uid; Immer wants a producer with no return value.
        session.update(t('resources:edit.assign'), (d) => {
          assignResource(p.task.uid, item.uid)(d);
        });
    } catch (e) {
      toast.error((e as Error).message === 'cycle' ? t('common:msg.cycle') : (e as Error).message);
      return;
    }
    p.onChanged(newText());
  };

  const onBlur = (e: FocusEvent<HTMLDivElement>) => {
    const next = e.relatedTarget as HTMLElement | null;
    // Focus moving to the filter box, a checkbox or the cell input is still "inside".
    if (next && (p.containerRef.current?.contains(next) || next.closest?.('[data-cell-editor]')))
      return;
    p.onBlurOutside();
  };

  const below = p.anchor.bottom + MAX_HEIGHT + 8 <= window.innerHeight || p.anchor.top < MAX_HEIGHT;
  const style: React.CSSProperties = {
    position: 'fixed',
    left: Math.max(4, Math.min(p.anchor.left, window.innerWidth - WIDTH - 4)),
    width: WIDTH,
    maxHeight: MAX_HEIGHT,
    ...(below ? { top: p.anchor.bottom + 2 } : { bottom: window.innerHeight - p.anchor.top + 2 }),
  };
  const label =
    p.kind === 'predecessors'
      ? t('picker.predecessors', { name: p.task.name })
      : t('picker.resources', { name: p.task.name });

  return createPortal(
    // Mouse presses must not move the focus away from the cell input.
    // eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions
    <div
      ref={p.containerRef}
      role="group"
      aria-label={label}
      data-cell-editor=""
      className="z-50 flex flex-col overflow-hidden rounded-md border border-border bg-surface text-[13px] shadow-panel"
      style={style}
      onMouseDown={(e) => {
        if (
          (e.target as HTMLElement).tagName !== 'INPUT' ||
          (e.target as HTMLInputElement).type === 'checkbox'
        )
          e.preventDefault();
      }}
      onBlur={onBlur}
    >
      <div className="border-b border-border p-1.5">
        <input
          className="h-7 w-full rounded border border-border bg-bg px-2 text-[13px] outline-none focus:border-focus"
          placeholder={t('picker.filter')}
          aria-label={t('picker.filter')}
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key === 'Escape') p.onEscape();
          }}
        />
      </div>
      <div ref={listRef} className="min-h-0 flex-1 overflow-auto py-1">
        {shown.length === 0 ? (
          <div className="px-3 py-2 text-fg-muted">{t('picker.empty')}</div>
        ) : null}
        {shown.map((item) => (
          <label
            key={item.uid}
            data-uid={item.uid}
            className={cn(
              'flex h-7 cursor-pointer items-center gap-2 pr-3 hover:bg-surface-2',
              item.checked && 'bg-accent-soft/40',
            )}
            style={{ paddingLeft: 10 + item.depth * 14 }}
          >
            <input
              type="checkbox"
              className="h-3.5 w-3.5 shrink-0 accent-accent"
              checked={item.checked}
              onChange={() => toggle(item)}
            />
            <span className="w-10 shrink-0 text-right tabular-nums text-fg-muted">{item.id}</span>
            <span className={cn('truncate', item.summary && 'font-semibold')}>{item.name}</span>
          </label>
        ))}
      </div>
    </div>,
    document.body,
  );
};

export default CellPicker;
