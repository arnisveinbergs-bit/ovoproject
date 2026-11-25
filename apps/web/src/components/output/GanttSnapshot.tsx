import { useEffect, useRef } from 'react';
import GanttChart from '../gantt/GanttChart';
import type { GanttChartHandle, GanttChartProps } from '../gantt/types';

export interface SnapshotResult {
  header: string;
  body: string;
  width: number;
  height: number;
}

/**
 * Mounts the real Gantt renderer off-screen at a fixed size, scrolls it to `scrollLeft`, waits
 * until it has drawn, then hands back both canvases as PNG data URLs. Used by printing so pages
 * look exactly like the screen. One snapshot per printed strip keeps every canvas small (large
 * canvases silently fail on GPU texture limits).
 */
export const GanttSnapshot = ({
  width,
  height,
  scrollLeft = 0,
  onReady,
  ...props
}: Omit<GanttChartProps, 'onScrollTop'> & {
  width: number;
  height: number;
  scrollLeft?: number;
  onReady: (r: SnapshotResult) => void;
}) => {
  const ref = useRef<HTMLDivElement>(null);
  const chart = useRef<GanttChartHandle>(null);
  const done = useRef(false);
  useEffect(() => {
    let raf = 0;
    let frames = 0;
    let scrolled = false;
    const tick = () => {
      if (done.current) return;
      frames++;
      if (!scrolled) {
        chart.current?.setScrollLeft(scrollLeft);
        scrolled = true;
      }
      const canvases = ref.current?.querySelectorAll('canvas') ?? [];
      const [header, body] = [canvases[0], canvases[1]];
      // The renderer sizes its canvases in its own animation frame; wait for that, then one more frame.
      const drawn =
        header && body && header.width > 1 && body.width > 1 && body.height > 1 && frames > 3;
      if ((drawn && frames > 4) || frames > 120) {
        if (!header || !body) return;
        done.current = true;
        onReady({
          header: header.toDataURL('image/png'),
          body: body.toDataURL('image/png'),
          width,
          height,
        });
        return;
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [onReady, width, height, scrollLeft]);
  return (
    <div
      ref={ref}
      style={{
        position: 'fixed',
        left: -100000,
        top: 0,
        width,
        height: height + props.headerHeight,
        display: 'flex',
        flexDirection: 'column',
        overflow: 'hidden',
        background: '#fff',
      }}
      aria-hidden
    >
      <GanttChart ref={chart} {...props} onScrollTop={() => {}} />
    </div>
  );
};
