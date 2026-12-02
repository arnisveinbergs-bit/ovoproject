import type { ViewKind } from '@ovoproject/core';
import { CalendarPrint } from './CalendarPrint';
import { GanttPrint, type GanttPrintProps } from './GanttPrint';
import { NetworkPrint } from './NetworkPrint';
import { printKindOf } from './print';
import { TimelinePrint } from './TimelinePrint';
import { UsagePrint } from './UsagePrint';

export interface PrintViewProps extends GanttPrintProps {
  /** The view on screen; it decides which page layout is used. */
  view: ViewKind;
  /** Document version (usage model cache key). */
  version: number;
  /** Width of the on-screen table pane of the usage views. */
  usageTableWidth: number;
  /** Uids pinned to the timeline (empty: level-1 tasks and milestones). */
  timelineTasks: readonly number[];
  /** Non-working-day shading of the calendar. */
  isNonWorkingDay: (dayStartMs: number) => boolean;
}

/**
 * Print layout of the current view, rendered into `#print-root`: the Gantt views and the
 * sheets go through `GanttPrint`, Task / Resource Usage through `UsagePrint`, the Network
 * Diagram through `NetworkPrint`, the Calendar through `CalendarPrint` (a page per month)
 * and the Timeline through `TimelinePrint`.
 */
export const PrintView = ({ view, version, usageTableWidth, timelineTasks, isNonWorkingDay, ...gantt }: PrintViewProps) => {
  const todayMs = gantt.todayMs ?? Date.now();
  switch (printKindOf(view)) {
    case 'usage':
      return (
        <UsagePrint
          kind={view === 'resourceUsage' ? 'resourceUsage' : 'taskUsage'}
          settings={gantt.settings}
          doc={gantt.doc}
          locale={gantt.locale}
          rows={gantt.rows}
          version={version}
          zoomId={gantt.zoomId}
          weekStartsOn={gantt.weekStartsOn}
          tableWidth={usageTableWidth}
          onReady={gantt.onReady}
          onProgress={gantt.onProgress}
        />
      );
    case 'network':
      return (
        <NetworkPrint
          settings={gantt.settings}
          doc={gantt.doc}
          locale={gantt.locale}
          rows={gantt.rows}
          showCritical={gantt.showCritical}
          onReady={gantt.onReady}
          onProgress={gantt.onProgress}
        />
      );
    case 'calendar':
      return (
        <CalendarPrint
          settings={gantt.settings}
          doc={gantt.doc}
          locale={gantt.locale}
          rows={gantt.rows}
          weekStartsOn={gantt.weekStartsOn}
          isNonWorkingDay={isNonWorkingDay}
          showCritical={gantt.showCritical}
          todayMs={Math.floor(todayMs / 86_400_000) * 86_400_000}
          onReady={gantt.onReady}
          onProgress={gantt.onProgress}
        />
      );
    case 'timeline':
      return (
        <TimelinePrint
          settings={gantt.settings}
          doc={gantt.doc}
          locale={gantt.locale}
          rows={gantt.rows}
          pinnedUids={timelineTasks}
          projectStartMs={gantt.projectStartMs ?? todayMs}
          projectFinishMs={gantt.projectFinishMs ?? todayMs}
          todayMs={todayMs}
          showCritical={gantt.showCritical}
          onReady={gantt.onReady}
          onProgress={gantt.onProgress}
        />
      );
    default:
      return <GanttPrint {...gantt} />;
  }
};
