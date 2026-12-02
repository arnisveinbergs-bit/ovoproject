import type { ViewKind } from '@ovoproject/core';
import { GanttPrint, type GanttPrintProps } from './GanttPrint';
import { NetworkPrint } from './NetworkPrint';
import { printKindOf } from './print';
import { UsagePrint } from './UsagePrint';

export interface PrintViewProps extends GanttPrintProps {
  /** The view on screen; it decides which page layout is used. */
  view: ViewKind;
  /** Document version (usage model cache key). */
  version: number;
  /** Width of the on-screen table pane of the usage views. */
  usageTableWidth: number;
}

/**
 * Print layout of the current view, rendered into `#print-root`: the Gantt views (and the
 * sheets, calendar and timeline, which print as the Gantt chart) go through `GanttPrint`,
 * Task / Resource Usage through `UsagePrint`, the Network Diagram through `NetworkPrint`.
 */
export const PrintView = ({ view, version, usageTableWidth, ...gantt }: PrintViewProps) => {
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
    default:
      return <GanttPrint {...gantt} />;
  }
};
