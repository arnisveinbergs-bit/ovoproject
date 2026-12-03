import { setTaskExpanded } from '@ovoproject/core';
import { ArrowDownToLine, ChevronsLeft, ChevronsRight, Diamond, Info, Link2, Link2Off, ListPlus, Trash2 } from 'lucide-react';
import { useEffect, useRef, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { deleteSelected, indentSelected, insertTaskAbove, insertTaskBelow, linkSelected, outdentSelected, selectedUids, toggleMilestoneSelected, unlinkSelected } from '@/app/actions';
import { session, setUi, useSession, useUi } from '@/app/store';
import { openFormatDialog } from './tableui/format';

export interface RowMenuState {
  uid: number;
  x: number;
  y: number;
}

interface Props {
  menu: RowMenuState;
  onClose: () => void;
  onOpenTask: (uid: number) => void;
}

/** Right-click menu for task rows; a plain positioned panel (closes on outside click / Escape). */
export const RowContextMenu = ({ menu, onClose, onOpenTask }: Props) => {
  const { t } = useTranslation();
  const { doc } = useSession();
  const ui = useUi();
  const ref = useRef<HTMLDivElement>(null);
  const task = doc.tasks.find((x) => x.uid === menu.uid);
  const count = selectedUids(doc).length;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    const onDown = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) onClose();
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('mousedown', onDown);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('mousedown', onDown);
    };
  }, [onClose]);

  useEffect(() => {
    // Keep the panel inside the viewport.
    const el = ref.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    if (r.bottom > window.innerHeight) el.style.top = `${Math.max(0, menu.y - r.height)}px`;
    if (r.right > window.innerWidth) el.style.left = `${Math.max(0, menu.x - r.width)}px`;
  }, [menu]);

  if (!task) return null;
  const run = (fn: () => void) => () => {
    onClose();
    fn();
  };
  const Item = ({ icon, label, onClick, disabled, shortcut }: { icon?: ReactNode; label: string; onClick: () => void; disabled?: boolean; shortcut?: string }) => (
    <button
      type="button"
      role="menuitem"
      disabled={disabled}
      onClick={onClick}
      className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-sm hover:bg-surface-2 disabled:opacity-40 disabled:hover:bg-transparent"
    >
      <span className="w-4 text-fg-muted">{icon}</span>
      <span className="flex-1">{label}</span>
      {shortcut ? <span className="text-xs text-fg-subtle">{shortcut}</span> : null}
    </button>
  );
  const Sep = () => <div className="my-1 h-px bg-border" />;
  return (
    <div ref={ref} role="menu" className="fixed z-50 min-w-56 rounded-md border bg-surface p-1 shadow-panel" style={{ left: menu.x, top: menu.y }}>
      <Item icon={<Info className="h-4 w-4" />} label={t('action.taskInfo')} onClick={run(() => onOpenTask(task.uid))} disabled={task.blank} />
      <Sep />
      <Item icon={<ListPlus className="h-4 w-4" />} label={t('action.insertTaskAbove')} onClick={run(insertTaskAbove)} shortcut="Insert" />
      <Item icon={<ArrowDownToLine className="h-4 w-4" />} label={t('action.insertTaskBelow')} onClick={run(insertTaskBelow)} />
      <Item icon={<Trash2 className="h-4 w-4" />} label={t('action.deleteTask')} onClick={run(deleteSelected)} shortcut="Delete" />
      <Sep />
      <Item icon={<ChevronsRight className="h-4 w-4" />} label={t('action.indent')} onClick={run(indentSelected)} shortcut="⌥⇧→" />
      <Item icon={<ChevronsLeft className="h-4 w-4" />} label={t('action.outdent')} onClick={run(outdentSelected)} shortcut="⌥⇧←" disabled={task.outlineLevel <= 1} />
      <Sep />
      <Item icon={<Link2 className="h-4 w-4" />} label={t('action.link')} onClick={run(linkSelected)} disabled={count < 2} />
      <Item icon={<Link2Off className="h-4 w-4" />} label={t('action.unlink')} onClick={run(unlinkSelected)} />
      <Item icon={<Diamond className="h-4 w-4" />} label={t('action.milestone')} onClick={run(toggleMilestoneSelected)} disabled={task.summary || task.blank} />
      <Sep />
      <Item label={t('tableui:format.font')} onClick={run(() => openFormatDialog('font'))} />
      <Item label={t('tableui:format.bar')} onClick={run(() => openFormatDialog('bar'))} disabled={task.blank} />
      <Sep />
      {ui.timelineTasks.includes(task.uid) ? (
        <Item label={t('tableui:view.removeFromTimeline')} onClick={run(() => setUi({ timelineTasks: ui.timelineTasks.filter((x) => x !== task.uid) }))} />
      ) : (
        <Item label={t('tableui:view.addToTimeline')} onClick={run(() => setUi({ timelineTasks: [...ui.timelineTasks, task.uid] }))} disabled={task.blank} />
      )}
      {task.summary ? (
        <>
          <Sep />
          <Item label={task.expanded ? t('edit.collapse') : t('edit.expand')} onClick={run(() => session.update(task.expanded ? t('edit.collapse') : t('edit.expand'), setTaskExpanded(task.uid, !task.expanded)))} />
        </>
      ) : null}
    </div>
  );
};
