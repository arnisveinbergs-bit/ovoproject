import { addRelation, buildDisplayRows, localToMs, msToDate, msToLocal, removeRelation, setFinish, setPercentComplete, setStart, WorkingCalendar, type DisplayRow, type ProjectDocument } from '@ovoproject/core';
import { LOCALE_TAGS, defaultWeekStart } from '@ovoproject/shared';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { resourceTexts } from '@/app/predecessors';
import { selectOnly, session, setUi, tableOf, updateTable, useSession, useUi } from '@/app/store';
import { defaultColumns } from '@/app/table-columns';
import { barKindOf, barTextsFor, effectiveBarStyle } from '@/app/bar-texts';
import { criticalPredecessorIds, ganttTooltipLines } from '@/app/gantt-tooltip';
import { FormatDialogs } from './tableui/format';
import { currentLocale } from '@/lib/i18n';
import { cn } from '@/lib/cn';
import { Button } from '@/ui/button';
import { DAY_MS, DEFAULT_ZOOM, GanttChart, fitZoom, unitStart, zoomById, zoomIn, zoomOut, type GanttChartHandle, type GanttLink, type GanttRow } from './gantt';
import { ResourceSheet } from './ResourceSheet';
import { ColumnPickerDialog, FieldSettingsDialog } from './tableui/dialogs';
import { ViewBar } from './tableui/ViewBar';
import { ROW_HEIGHT, TaskTable } from './TaskTable';
import { TaskToolbar } from './TaskToolbar';
import { OtherViews } from './views/OtherViews';
import { ExportDialog } from './output/ExportDialog';
import { FindBar } from './output/FindBar';
import { PrintDialog } from './output/PrintDialog';
import { PrintView } from './output/PrintView';
import { defaultPrintSettings, printKindOf, type PrintSettings } from './output/print';

const HEADER_HEIGHT = ROW_HEIGHT + 1;

const projectCalendar = (doc: ProjectDocument): WorkingCalendar => {
  const all = WorkingCalendar.buildAll(doc);
  return (doc.project.defaultCalendarUid !== null ? all.get(doc.project.defaultCalendarUid) : undefined) ?? [...all.values()].find((c) => c.calendar.baseUid === null) ?? WorkingCalendar.standard();
};

export interface PlanViewProps {
  onOpenTask: (uid: number) => void;
  onOpenWorkingTime?: (calendarUid?: number) => void;
  onOpenProjectInfo?: () => void;
}

/** Table on the left, Gantt on the right, one shared vertical scroll position; other views by `ui.view`. */
export const PlanView = ({ onOpenTask, onOpenWorkingTime, onOpenProjectInfo }: PlanViewProps) => {
  const { t } = useTranslation();
  const { doc, version } = useSession();
  const ui = useUi();
  const locale = currentLocale();
  const [scrollTop, setScrollTop] = useState(0);
  const ganttRef = useRef<GanttChartHandle>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const [linkMenu, setLinkMenu] = useState<{ link: GanttLink; x: number; y: number } | null>(null);
  const [columnPicker, setColumnPicker] = useState<number | null>(null);
  const [fieldSettings, setFieldSettings] = useState<string | null>(null);
  const [printing, setPrinting] = useState<{ settings: PrintSettings; onProgress: (done: number, total: number) => void; resolve: () => void } | null>(null);

  const view = ui.view;
  const tableView = view === 'trackingGantt' ? 'trackingGantt' : view === 'taskSheet' ? 'taskSheet' : 'gantt';
  // Usage, network, calendar and timeline views follow the Gantt table's filter, sort and group.
  const table = tableOf(tableView);
  const rows = useMemo(() => buildDisplayRows(doc, table, { collapsedGroups: ui.collapsedGroups, baselineIndex: ui.baselineIndex }), [doc, table, ui.collapsedGroups, ui.baselineIndex]);
  const zoom = zoomById(ui.zoomId) ?? DEFAULT_ZOOM;
  const weekStartsOn: 0 | 1 = defaultWeekStart(locale) === 'sun' ? 0 : 1;

  const calendarInfo = useMemo(() => {
    const cal = projectCalendar(doc);
    return { isNonWorkingDay: (dayStartMs: number) => !cal.isWorkingDay(dayStartMs) };
  }, [doc]);

  const resources = useMemo(() => resourceTexts(doc), [doc]);
  const criticalPreds = useMemo(() => criticalPredecessorIds(doc), [doc]);
  const ganttRows = useMemo<GanttRow[]>(
    () =>
      rows.map((row, index) => {
        if (row.kind === 'group') {
          return { uid: -1 - index, index, name: row.label, summary: true, milestone: false, critical: false, active: true, manual: false, startMs: row.start ? localToMs(row.start) : null, finishMs: row.finish ? localToMs(row.finish) : null, percentComplete: row.percentComplete, outlineLevel: 0 };
        }
        const task = row.task;
        const b = task.baselines[String(ui.baselineIndex)];
        const override = ui.taskBars[String(task.uid)];
        const style = effectiveBarStyle(barKindOf(task, ui.showCritical), ui.barStyles, override);
        const texts = barTextsFor(doc, task, style, locale, resources);
        if (view === 'trackingGantt' && !texts.right) texts.right = `${task.percentComplete}%`;
        return {
          uid: task.uid,
          index,
          name: task.name,
          summary: task.summary,
          milestone: task.milestone,
          critical: task.critical,
          active: task.active,
          manual: task.mode === 'manual',
          startMs: task.start ? localToMs(task.start) : null,
          finishMs: task.finish ? localToMs(task.finish) : null,
          percentComplete: task.percentComplete,
          baselineStartMs: b?.start ? localToMs(b.start) : null,
          baselineFinishMs: b?.finish ? localToMs(b.finish) : null,
          deadlineMs: task.deadline ? localToMs(task.deadline) : null,
          label: resources.get(task.uid),
          texts,
          slackEndMs: task.lateFinish ? localToMs(task.lateFinish) : null,
          style: override,
          outlineLevel: task.outlineLevel,
          tooltip: ganttTooltipLines(task, doc, locale, t, criticalPreds.get(task.uid)),
        };
      }),
    [rows, resources, ui.baselineIndex, view, ui.taskBars, ui.barStyles, ui.showCritical, doc, locale, criticalPreds, t],
  );

  const links = useMemo<GanttLink[]>(() => {
    const critical = new Map(doc.tasks.map((x) => [x.uid, x.critical]));
    return doc.relations.map((r) => ({ fromUid: r.predecessorUid, toUid: r.successorUid, type: r.type, critical: !!critical.get(r.predecessorUid) && !!critical.get(r.successorUid) }));
  }, [doc.relations, doc.tasks]);

  const { originMs, endMs, spanStart, spanEnd } = useMemo(() => {
    let min = Number.POSITIVE_INFINITY;
    let max = Number.NEGATIVE_INFINITY;
    for (const x of doc.tasks) {
      if (x.start) min = Math.min(min, localToMs(x.start));
      if (x.finish) max = Math.max(max, localToMs(x.finish));
    }
    if (doc.project.startDate) min = Math.min(min, localToMs(doc.project.startDate));
    if (!Number.isFinite(min)) min = Date.UTC(new Date().getFullYear(), new Date().getMonth(), 1);
    if (!Number.isFinite(max)) max = min + 90 * DAY_MS;
    return { spanStart: min, spanEnd: max, originMs: unitStart(min - 7 * DAY_MS, zoom.top, weekStartsOn), endMs: max + 60 * DAY_MS };
  }, [doc.tasks, doc.project.startDate, zoom.top, weekStartsOn]);

  const projectStartMs = doc.project.startDate ? localToMs(doc.project.startDate) : null;
  const projectFinishMs = doc.project.finishDate ? localToMs(doc.project.finishDate) : null;
  const statusDateMs = doc.project.statusDate ? localToMs(doc.project.statusDate) : null;
  const todayMs = useMemo(() => {
    const n = new Date();
    return Date.UTC(n.getFullYear(), n.getMonth(), n.getDate(), n.getHours(), n.getMinutes());
  }, []);

  const changeZoom = useCallback(
    (direction: -1 | 1 | 0) => {
      const el = containerRef.current;
      const width = Math.max(200, (el?.clientWidth ?? 1200) - ui.tableWidth - 6);
      const next = direction === 0 ? fitZoom(spanEnd - spanStart + 14 * DAY_MS, width) : direction > 0 ? zoomIn(zoom) : zoomOut(zoom);
      if (next.id === zoom.id && direction !== 0) return;
      const left = ganttRef.current?.getScrollLeft() ?? 0;
      const centreMs = originMs + ((left + width / 2) / next.pxPerDay) * DAY_MS * (next.pxPerDay / zoom.pxPerDay);
      setUi({ zoomId: next.id });
      requestAnimationFrame(() => ganttRef.current?.scrollToMs(direction === 0 ? spanStart - 3 * DAY_MS : centreMs, direction === 0 ? 'start' : 'center'));
    },
    [zoom, originMs, spanStart, spanEnd, ui.tableWidth],
  );

  useEffect(() => {
    if (!ui.zoomRequest) return;
    changeZoom(ui.zoomRequest.direction);
    setUi({ zoomRequest: null });
  }, [ui.zoomRequest, changeZoom]);

  const openedRef = useRef<string | null>(null);
  useEffect(() => {
    const key = `${ui.fileName}|${doc.source.path}|${doc.tasks.length > 0}`;
    if (openedRef.current === key) return;
    openedRef.current = key;
    const target = projectStartMs ?? spanStart;
    requestAnimationFrame(() => ganttRef.current?.scrollToMs(target - 3 * DAY_MS, 'start'));
  }, [ui.fileName, doc.source.path, doc.tasks.length, projectStartMs, spanStart]);

  useEffect(() => {
    if (!ui.scrollToSelected || ui.selectedUid === null) return;
    const task = doc.tasks.find((x) => x.uid === ui.selectedUid);
    if (task?.start) ganttRef.current?.scrollToMs(localToMs(task.start) - 2 * DAY_MS, 'start');
    const index = rows.findIndex((r) => r.kind === 'task' && r.task.uid === ui.selectedUid);
    if (index >= 0) ganttRef.current?.scrollToRow(Math.max(0, index - 3));
  }, [ui.scrollToSelected, ui.selectedUid, doc.tasks, rows]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (!(e.ctrlKey || e.metaKey)) return;
      e.preventDefault();
      changeZoom(e.deltaY < 0 ? 1 : -1);
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [changeZoom]);

  const onSplitterDown = (e: React.PointerEvent) => {
    const startX = e.clientX;
    const startWidth = ui.tableWidth;
    const move = (ev: PointerEvent) => setUi({ tableWidth: Math.max(200, Math.min(startWidth + ev.clientX - startX, (containerRef.current?.clientWidth ?? 2000) - 200)) });
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  const dayWithTime = (ms: number, time: string) => (zoom.bottom === 'hour' ? msToLocal(ms) : `${msToDate(ms)}T${time}:00`);
  const onMoveTask = (uid: number, newStartMs: number) => uid >= 0 && session.update(t('edit.moveTask'), setStart(uid, dayWithTime(newStartMs, doc.project.defaultStartTime)));
  const onResizeTask = (uid: number, newFinishMs: number) => uid >= 0 && session.update(t('edit.resizeTask'), setFinish(uid, zoom.bottom === 'hour' ? msToLocal(newFinishMs) : `${msToDate(newFinishMs - 1)}T${doc.project.defaultFinishTime}:00`));
  const onSetProgress = (uid: number, percent: number) => uid >= 0 && session.update(t('edit.progress'), setPercentComplete(uid, percent));
  const onLink = (fromUid: number, toUid: number) => {
    if (fromUid < 0 || toUid < 0) return;
    if (doc.relations.some((r) => r.predecessorUid === fromUid && r.successorUid === toUid)) {
      toast.message(t('msg.linkExists'));
      return;
    }
    try {
      session.update(t('edit.addLink'), addRelation(fromUid, toUid));
    } catch {
      toast.error(t('msg.cycle'));
    }
  };
  const linkName = (uid: number) => doc.tasks.find((x) => x.uid === uid)?.id ?? uid;

  const insertColumnAt = (field: string) => {
    if (columnPicker === null) return;
    const configs = table.columns.length ? table.columns : defaultColumns(tableView);
    if (configs.some((c) => c.field === field)) return;
    const next = [...configs];
    next.splice(columnPicker, 0, { field, width: 110 });
    updateTable(tableView, { columns: next });
  };

  const columnConfigs = table.columns.length ? table.columns : defaultColumns(tableView);
  const columnFields = columnConfigs.map((c) => c.field);
  const closeOutput = (o: boolean) => {
    if (!o) setUi({ outputDialog: null });
  };
  const printInitial = useMemo(() => {
    const from = doc.project.startDate ?? doc.tasks.find((x) => x.start)?.start ?? msToLocal(Date.now());
    const to = doc.project.finishDate ?? doc.tasks.reduce<string | null>((m, x) => (x.finish && (!m || x.finish > m) ? x.finish : m), null) ?? from;
    return defaultPrintSettings(ui.fileName?.replace(/\.[^.]+$/, '') ?? doc.project.title ?? doc.project.name ?? '', from.slice(0, 10), to.slice(0, 10));
  }, [doc.project.startDate, doc.project.finishDate, doc.project.title, doc.project.name, doc.tasks, ui.fileName]);
  const printRange = useMemo(() => {
    let min = Number.POSITIVE_INFINITY;
    let max = Number.NEGATIVE_INFINITY;
    for (const r of rows) {
      if (r.kind !== 'task' || r.task.blank) continue;
      if (r.task.start) min = Math.min(min, localToMs(r.task.start));
      if (r.task.finish) max = Math.max(max, localToMs(r.task.finish));
    }
    return { min, max };
  }, [rows]);
  const dialogs = (
    <>
      <ColumnPickerDialog open={columnPicker !== null} onOpenChange={(o) => !o && setColumnPicker(null)} onPick={insertColumnAt} />
      <FieldSettingsDialog field={fieldSettings} onOpenChange={(o) => !o && setFieldSettings(null)} />
      <FormatDialogs />
      <PrintDialog
        open={ui.outputDialog === 'print'}
        onOpenChange={closeOutput}
        initial={printInitial}
        kind={printKindOf(view)}
        rowCount={rows.length}
        dataRange={printRange}
        prepare={(settings, onProgress) => new Promise<void>((resolve) => setPrinting({ settings, onProgress, resolve }))}
        cleanup={() => setPrinting(null)}
      />
      {ui.outputDialog === 'excel' || ui.outputDialog === 'csv' ? <ExportDialog kind={ui.outputDialog} open onOpenChange={closeOutput} rows={rows as DisplayRow[]} columns={columnFields} /> : null}
      {printing ? (
        <PrintView
          view={view}
          version={version}
          usageTableWidth={ui.tableWidth}
          timelineTasks={ui.timelineTasks}
          isNonWorkingDay={calendarInfo.isNonWorkingDay}
          settings={printing.settings}
          doc={doc}
          locale={locale}
          rows={rows as DisplayRow[]}
          ganttRows={ganttRows}
          links={links}
          columns={columnConfigs.map((c) => ({ field: c.field, width: c.width }))}
          baselineIndex={ui.baselineIndex}
          zoomId={ui.zoomId}
          calendar={calendarInfo}
          barStyles={ui.barStyles}
          taskFormats={ui.taskFormats}
          showCritical={ui.showCritical}
          showBaseline={ui.showBaseline || view === 'trackingGantt'}
          showSlack={ui.showSlack}
          todayMs={todayMs}
          projectStartMs={projectStartMs}
          projectFinishMs={projectFinishMs}
          weekStartsOn={weekStartsOn}
          onProgress={printing.onProgress}
          onReady={printing.resolve}
        />
      ) : null}
    </>
  );

  const showGantt = view === 'gantt' || view === 'trackingGantt';
  const taskTable = (
    <TaskTable rows={rows} view={tableView} scrollTop={scrollTop} onScrollTop={setScrollTop} onOpenTask={onOpenTask} onInsertColumn={(i) => setColumnPicker(i)} onFieldSettings={(f) => setFieldSettings(f)} />
  );

  let body: React.ReactNode;
  if (view === 'resourceSheet') body = <ResourceSheet />;
  else if (view === 'taskSheet') body = <div className="h-full">{taskTable}</div>;
  else if (showGantt)
    body = (
      <div ref={containerRef} className="relative flex min-h-0 h-full flex-1">
        <div className="min-w-0 shrink-0" style={{ width: ui.tableWidth }}>
          {taskTable}
        </div>
        <div className="w-1.5 shrink-0 cursor-col-resize bg-border hover:bg-accent" onPointerDown={onSplitterDown} />
        <div className="relative min-w-0 flex-1">
          <GanttChart
            ref={ganttRef}
            rows={ganttRows}
            links={links}
            zoom={zoom}
            originMs={originMs}
            endMs={endMs}
            rowHeight={ROW_HEIGHT}
            headerHeight={HEADER_HEIGHT}
            selectedUid={ui.selectedUid}
            todayMs={todayMs}
            projectStartMs={projectStartMs}
            projectFinishMs={projectFinishMs}
            statusDateMs={statusDateMs}
            calendar={calendarInfo}
            scrollTop={scrollTop}
            onScrollTop={setScrollTop}
            localeTag={LOCALE_TAGS[locale]}
            weekStartsOn={weekStartsOn}
            showCritical={ui.showCritical}
            showBaseline={ui.showBaseline || view === 'trackingGantt'}
            showSlack={ui.showSlack}
            barStyles={ui.barStyles}
            onSelect={(uid) => uid >= 0 && selectOnly(uid)}
            onOpenTask={(uid) => uid >= 0 && onOpenTask(uid)}
            onMoveTask={onMoveTask}
            onResizeTask={onResizeTask}
            onSetProgress={onSetProgress}
            onLink={onLink}
            onLinkClick={(link, x, y) => {
              const rect = containerRef.current?.getBoundingClientRect();
              setLinkMenu({ link, x: x - (rect?.left ?? 0), y: y - (rect?.top ?? 0) });
            }}
          />
        </div>
        {linkMenu ? (
          <>
            {/* eslint-disable-next-line jsx-a11y/no-static-element-interactions, jsx-a11y/click-events-have-key-events */}
            <div className="absolute inset-0 z-40" onClick={() => setLinkMenu(null)} onContextMenu={(e) => e.preventDefault()} />
            <div className={cn('absolute z-50 rounded-md border bg-surface p-1 shadow-panel')} style={{ left: linkMenu.x, top: linkMenu.y }}>
              <div className="px-2 py-1 text-xs text-fg-muted">{t('gantt.linkMenu', { from: linkName(linkMenu.link.fromUid), to: linkName(linkMenu.link.toUid) })}</div>
              <Button size="sm" variant="danger" className="w-full justify-start" onClick={() => { session.update(t('edit.removeLink'), removeRelation(linkMenu.link.fromUid, linkMenu.link.toUid)); setLinkMenu(null); }}>
                {t('gantt.deleteLink')}
              </Button>
            </div>
          </>
        ) : null}
      </div>
    );
  else body = <OtherViews view={view} rows={rows as DisplayRow[]} zoom={zoom} originMs={originMs} endMs={endMs} scrollTop={scrollTop} onScrollTop={setScrollTop} onOpenTask={onOpenTask} todayMs={todayMs} projectStartMs={projectStartMs} projectFinishMs={projectFinishMs} weekStartsOn={weekStartsOn} isNonWorkingDay={calendarInfo.isNonWorkingDay} />;

  return (
    <div className="flex h-full min-h-0 flex-col">
      <TaskToolbar onOpenTask={onOpenTask} onZoom={changeZoom} onOpenWorkingTime={onOpenWorkingTime} onOpenProjectInfo={onOpenProjectInfo} />
      <ViewBar />
      <FindBar rows={rows as DisplayRow[]} columns={columnFields} />
      <div className="min-h-0 flex-1">{body}</div>
      {dialogs}
    </div>
  );
};
