import type { DisplayRow, ProjectDocument } from '@ovoproject/core';
import { LOCALE_TAGS, type Locale } from '@ovoproject/shared';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { TimelineView, timelineTasksOf } from '../views/timeline';
import { PAGE_FOOTER_PX, PAGE_HEADER_PX, pageArea, pageCss, type PrintSettings } from './print';
import { PrintPage } from './PrintPage';

/** Room on the right for the project finish date label, which the band draws past its last bar. */
const RIGHT_INSET = 64;

export interface TimelinePrintProps {
  settings: PrintSettings;
  doc: ProjectDocument;
  locale: Locale;
  /** Display rows of the table (filter and sort applied); group headers are skipped. */
  rows: DisplayRow[];
  /** Uids pinned to the timeline; empty means the level-1 tasks and milestones. */
  pinnedUids: readonly number[];
  projectStartMs: number;
  projectFinishMs: number;
  todayMs: number;
  showCritical: boolean;
  onReady: () => void;
  onProgress?: (done: number, total: number) => void;
}

/**
 * Print layout of the Timeline: the same SVG band as on screen, drawn at the page width on
 * a single page and shrunk when its lanes would not fit the page height.
 */
export const TimelinePrint = (p: TimelinePrintProps) => {
  const { settings } = p;
  const area = pageArea(settings);
  const bodyHeight = area.height - PAGE_HEADER_PX - PAGE_FOOTER_PX;
  const tasks = useMemo(
    () =>
      timelineTasksOf(
        p.rows.filter((r): r is Extract<DisplayRow, { kind: 'task' }> => r.kind === 'task').map((r) => r.task).filter((x) => !x.blank),
        p.pinnedUids,
      ),
    [p.rows, p.pinnedUids],
  );
  const ref = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);

  // The band reports its height on the <svg>; the print root is display:none on screen,
  // so the attribute is read instead of the layout size.
  useLayoutEffect(() => {
    const h = Number(ref.current?.querySelector('svg')?.getAttribute('height') ?? 0);
    setScale(h > bodyHeight ? bodyHeight / h : 1);
  }, [tasks, bodyHeight, area.width]);

  useEffect(() => {
    p.onProgress?.(1, 1);
    const id = requestAnimationFrame(() => p.onReady());
    return () => cancelAnimationFrame(id);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const root = document.getElementById('print-root');
  if (!root) return null;

  return createPortal(
    <>
      <style>{`${pageCss(settings)} #print-root .print-page { width: ${area.width}px; height: ${area.height}px; }`}</style>
      <PrintPage title={settings.title} locale={p.locale} page={1} pages={1} scale={scale} width={area.width}>
        <div ref={ref} className="print-timeline" style={{ width: area.width }}>
          <TimelineView
            static
            width={area.width - RIGHT_INSET}
            tasks={tasks}
            projectStartMs={p.projectStartMs}
            projectFinishMs={p.projectFinishMs}
            todayMs={p.todayMs}
            localeTag={LOCALE_TAGS[p.locale]}
            selectedUid={null}
            onSelect={() => {}}
            onOpenTask={() => {}}
            showCritical={p.showCritical}
          />
        </div>
      </PrintPage>
    </>,
    root,
  );
};
