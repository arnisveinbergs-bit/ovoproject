import { startOfDay, type DisplayRow, type Task, type ViewKind } from '@ovoproject/core';
import { LOCALE_TAGS, fmtDuration, fmtShortDate } from '@ovoproject/shared';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { msToLocal } from '@ovoproject/core';
import { CalendarView } from './calendar';
import { NetworkDiagram } from './network';
import { TimelineView } from './timeline';
import { selectOnly, setUi, useSession, useUi } from '@/app/store';
import { currentLocale } from '@/lib/i18n';
import type { ZoomLevel } from '../gantt';
import { ResourceUsageView, TaskUsageView } from './usage';

export interface OtherViewsProps {
  view: ViewKind;
  rows: DisplayRow[];
  zoom: ZoomLevel;
  originMs: number;
  endMs: number;
  scrollTop: number;
  onScrollTop: (top: number) => void;
  onOpenTask: (uid: number) => void;
  todayMs: number;
  projectStartMs: number | null;
  projectFinishMs: number | null;
  weekStartsOn: 0 | 1;
  isNonWorkingDay: (dayStartMs: number) => boolean;
}

/** Host for the usage, network, calendar and timeline views. */
export const OtherViews = (p: OtherViewsProps) => {
  const { t } = useTranslation();
  const { doc, version } = useSession();
  const ui = useUi();
  const locale = currentLocale();
  const localeTag = LOCALE_TAGS[locale];
  // Tasks in the order of the table's display rows (filter, sort and group applied); group
  // headers are skipped for the views that cannot show them.
  const tasks = useMemo(() => p.rows.filter((r): r is Extract<DisplayRow, { kind: 'task' }> => r.kind === 'task').map((r) => r.task).filter((x) => !x.blank), [p.rows]);
  const taskUids = useMemo(() => new Set(tasks.map((x) => x.uid)), [tasks]);
  const scrollToMs = useMemo(() => (p.projectStartMs ?? p.originMs) - 3 * 86_400_000, [p.projectStartMs, p.originMs]);
  const [monthMs, setMonthMs] = useState(() => {
    const base = p.projectStartMs ?? p.todayMs;
    const d = new Date(base);
    return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1);
  });
  const timelineTasks = useMemo(() => {
    const pinned = new Set(ui.timelineTasks);
    const picked = tasks.filter((x) => pinned.has(x.uid));
    return picked.length ? picked : tasks.filter((x) => x.outlineLevel === 1 || x.milestone);
  }, [tasks, ui.timelineTasks]);
  const common = {
    doc,
    zoom: p.zoom,
    originMs: p.originMs,
    endMs: p.endMs,
    scrollTop: p.scrollTop,
    onScrollTop: p.onScrollTop,
    tableWidth: ui.tableWidth,
    onTableWidth: (width: number) => setUi({ tableWidth: width }),
    localeTag,
    weekStartsOn: p.weekStartsOn,
    version,
  };
  switch (p.view) {
    case 'taskUsage':
      return <TaskUsageView {...common} displayRows={p.rows} scrollToMs={scrollToMs} selectedUid={ui.selectedUid} onSelectTask={selectOnly} onOpenTask={p.onOpenTask} />;
    case 'resourceUsage':
      return <ResourceUsageView {...common} taskUids={taskUids} scrollToMs={scrollToMs} selectedResourceUid={ui.selectedResourceUid} onSelectResource={(uid) => setUi({ selectedResourceUid: uid })} onSelectTask={selectOnly} onOpenTask={p.onOpenTask} />;
    case 'network':
      return (
        <NetworkDiagram
          tasks={tasks}
          relations={doc.relations}
          selectedUid={ui.selectedUid}
          onSelect={selectOnly}
          onOpenTask={p.onOpenTask}
          localeTag={localeTag}
          showCritical={ui.showCritical}
          fmtDate={(ms) => fmtShortDate(msToLocal(ms), locale)}
          fmtDuration={(task: Task) => fmtDuration(task.duration, locale, doc.project, task.estimated)}
        />
      );
    case 'calendar':
      return (
        <CalendarView
          tasks={tasks}
          monthMs={monthMs}
          onMonthChange={setMonthMs}
          selectedUid={ui.selectedUid}
          onSelect={selectOnly}
          onOpenTask={p.onOpenTask}
          localeTag={localeTag}
          weekStartsOn={p.weekStartsOn}
          isNonWorkingDay={p.isNonWorkingDay}
          showCritical={ui.showCritical}
          todayMs={startOfDay(p.todayMs)}
        />
      );
    case 'timeline':
      return (
        <TimelineView
          tasks={timelineTasks}
          projectStartMs={p.projectStartMs ?? p.originMs}
          projectFinishMs={p.projectFinishMs ?? p.endMs}
          todayMs={p.todayMs}
          localeTag={localeTag}
          selectedUid={ui.selectedUid}
          onSelect={selectOnly}
          onOpenTask={p.onOpenTask}
          onRemove={ui.timelineTasks.length ? (uid) => setUi({ timelineTasks: ui.timelineTasks.filter((x) => x !== uid) }) : undefined}
          showCritical={ui.showCritical}
        />
      );
    default:
      return <div className="flex h-full items-center justify-center text-sm text-fg-muted">{t(`tableui:view.${p.view}`)}</div>;
  }
};
