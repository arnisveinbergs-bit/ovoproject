import { ArrowDownToLine, ArrowUpToLine, CalendarClock, ChevronsLeft, ChevronsRight, Diamond, FileCog, Info, Link2, Link2Off, ListPlus, Trash2, ZoomIn, ZoomOut, Maximize2, GanttChartSquare, RefreshCw, Users, UserPlus, UserMinus } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { deleteSelected, indentSelected, insertTaskAbove, insertTaskBelow, linkSelected, outdentSelected, toggleMilestoneSelected, unlinkSelected, selectedUids } from '@/app/actions';
import { session, setUi, useSession, useUi } from '@/app/store';
import { reschedule } from '@ovoproject/core';
import { Button } from '@/ui/button';
import { deleteSelectedResource, insertResource } from './ResourceSheet';
import { cn } from '@/lib/cn';

export interface TaskToolbarProps {
  onOpenTask: (uid: number) => void;
  onZoom: (direction: -1 | 1 | 0) => void;
  onOpenWorkingTime?: (calendarUid?: number) => void;
  onOpenProjectInfo?: () => void;
}

export const TaskToolbar = ({ onOpenTask, onZoom, onOpenWorkingTime, onOpenProjectInfo }: TaskToolbarProps) => {
  const { t } = useTranslation();
  const ui = useUi();
  const { doc } = useSession();
  const sel = selectedUids(doc);
  const one = ui.selectedUid !== null;
  const task = one ? doc.tasks.find((x) => x.uid === ui.selectedUid) : undefined;
  const Sep = () => <span className="mx-1 h-5 w-px bg-border" />;
  const ViewSwitch = () => (
    <div className="mr-1 flex rounded-md border border-border p-0.5" role="tablist" aria-label={t('resources:view.switch')}>
      <button type="button" role="tab" aria-selected={ui.view === 'gantt'} className={cn('rounded px-2 py-0.5 text-xs', ui.view === 'gantt' ? 'bg-accent text-accent-fg' : 'hover:bg-surface-2')} onClick={() => setUi({ view: 'gantt' })}>
        {t('resources:view.gantt')}
      </button>
      <button type="button" role="tab" aria-selected={ui.view === 'resourceSheet'} className={cn('rounded px-2 py-0.5 text-xs', ui.view === 'resourceSheet' ? 'bg-accent text-accent-fg' : 'hover:bg-surface-2')} onClick={() => setUi({ view: 'resourceSheet' })}>
        {t('resources:view.resourceSheet')}
      </button>
    </div>
  );
  if (ui.view === 'resourceSheet') {
    return (
      <div className="flex h-9 shrink-0 items-center gap-0.5 border-b bg-surface px-2">
        <ViewSwitch />
        <Button size="sm" onClick={insertResource} disabled={!ui.hasProject} title={`${t('resources:action.insert')} (Insert)`}>
          <UserPlus className="h-4 w-4" />
          <span className="hidden lg:inline">{t('resources:action.insert')}</span>
        </Button>
        <Button size="sm" onClick={deleteSelectedResource} disabled={ui.selectedResourceUid === null} title={`${t('resources:action.delete')} (Delete)`}>
          <UserMinus className="h-4 w-4" />
        </Button>
        <Sep />
        <Button size="sm" onClick={() => onOpenWorkingTime?.(doc.resources.find((r) => r.uid === ui.selectedResourceUid)?.calendarUid ?? undefined)} disabled={!ui.hasProject} title={t('resources:action.workingTime')}>
          <CalendarClock className="h-4 w-4" />
          <span className="hidden lg:inline">{t('resources:action.workingTime')}</span>
        </Button>
        <span className="flex-1" />
        <span className="text-xs text-fg-muted">
          <Users className="mr-1 inline h-3.5 w-3.5" />
          {doc.resources.length}
        </span>
      </div>
    );
  }
  return (
    <div className="flex h-9 shrink-0 items-center gap-0.5 border-b bg-surface px-2">
      <ViewSwitch />
      <Button size="sm" onClick={insertTaskAbove} disabled={!ui.hasProject} title={`${t('action.insertTask')} (Insert)`}>
        <ListPlus className="h-4 w-4" />
        <span className="hidden lg:inline">{t('action.insertTask')}</span>
      </Button>
      <Button size="sm" onClick={insertTaskBelow} disabled={!ui.hasProject} aria-label={t('action.insertTask')} title={t('action.insertTask')}>
        <ArrowDownToLine className="h-4 w-4" />
      </Button>
      <Button size="sm" onClick={deleteSelected} disabled={!sel.length} title={`${t('action.deleteTask')} (Delete)`}>
        <Trash2 className="h-4 w-4" />
      </Button>
      <Sep />
      <Button size="sm" onClick={outdentSelected} disabled={!sel.length} title={`${t('action.outdent')} (⌥⇧←)`}>
        <ChevronsLeft className="h-4 w-4" />
      </Button>
      <Button size="sm" onClick={indentSelected} disabled={!sel.length} title={`${t('action.indent')} (⌥⇧→)`}>
        <ChevronsRight className="h-4 w-4" />
      </Button>
      <Sep />
      <Button size="sm" onClick={linkSelected} disabled={sel.length < 2} title={t('action.link')}>
        <Link2 className="h-4 w-4" />
      </Button>
      <Button size="sm" onClick={unlinkSelected} disabled={!sel.length} title={t('action.unlink')}>
        <Link2Off className="h-4 w-4" />
      </Button>
      <Button size="sm" onClick={toggleMilestoneSelected} disabled={!task || task.summary} title={t('action.milestone')} className={task?.milestone ? 'bg-surface-2' : undefined}>
        <Diamond className="h-4 w-4" />
      </Button>
      <Button size="sm" onClick={() => task && onOpenTask(task.uid)} disabled={!task || task.blank} title={t('action.taskInfo')}>
        <Info className="h-4 w-4" />
        <span className="hidden lg:inline">{t('action.taskInfo')}</span>
      </Button>
      <Sep />
      <Button size="sm" onClick={() => session.update(t('action.recalculate'), (d) => void reschedule(d))} disabled={!ui.hasProject} title={t('action.recalculate')}>
        <RefreshCw className="h-4 w-4" />
      </Button>
      <Sep />
      <Button size="sm" onClick={() => onOpenWorkingTime?.(task?.calendarUid ?? undefined)} disabled={!ui.hasProject} title={t('resources:action.workingTime')} aria-label={t('resources:action.workingTime')}>
        <CalendarClock className="h-4 w-4" />
      </Button>
      <Button size="sm" onClick={() => onOpenProjectInfo?.()} disabled={!ui.hasProject} title={t('resources:action.projectInfo')} aria-label={t('resources:action.projectInfo')}>
        <FileCog className="h-4 w-4" />
      </Button>
      <span className="flex-1" />
      <Button size="sm" onClick={() => setUi({ showGantt: !ui.showGantt })} disabled={!ui.hasProject} title={t('action.showGantt')} className={ui.showGantt ? 'bg-surface-2' : undefined}>
        <GanttChartSquare className="h-4 w-4" />
      </Button>
      <Button size="sm" onClick={() => onZoom(-1)} disabled={!ui.showGantt} title={t('action.zoomOut')} aria-label={t('action.zoomOut')}>
        <ZoomOut className="h-4 w-4" />
      </Button>
      <Button size="sm" onClick={() => onZoom(1)} disabled={!ui.showGantt} title={t('action.zoomIn')} aria-label={t('action.zoomIn')}>
        <ZoomIn className="h-4 w-4" />
      </Button>
      <Button size="sm" onClick={() => onZoom(0)} disabled={!ui.showGantt} title={t('action.zoomFit')} aria-label={t('action.zoomFit')}>
        <Maximize2 className="h-4 w-4" />
      </Button>
      <Button size="sm" onClick={() => setUi({ scrollToSelected: Date.now() })} disabled={!one || !ui.showGantt} title={t('action.scrollToTask')} aria-label={t('action.scrollToTask')}>
        <ArrowUpToLine className="h-4 w-4 rotate-90" />
      </Button>
    </div>
  );
};
