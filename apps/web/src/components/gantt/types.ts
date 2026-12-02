/**
 * Contract between the document/table side and the Gantt renderer. The renderer knows
 * nothing about the document: it draws rows and links it is given and reports gestures back.
 * Times are "local epoch milliseconds": a wall-clock LocalDateTime interpreted as UTC
 * (see packages/core `localToMs` / `msToLocal`), so no DST or time zone shifts occur.
 */

export interface GanttRow {
  uid: number;
  /** Row index in the visible list; y = index * rowHeight. */
  index: number;
  name: string;
  summary: boolean;
  milestone: boolean;
  critical: boolean;
  active: boolean;
  manual: boolean;
  /** null when the task has no dates (blank rows, unscheduled manual tasks). */
  startMs: number | null;
  finishMs: number | null;
  percentComplete: number;
  /** Baseline bar (Tracking Gantt), when a baseline exists. */
  baselineStartMs?: number | null;
  baselineFinishMs?: number | null;
  deadlineMs?: number | null;
  /** Text drawn right of the bar (MS Project default: resource names). */
  label?: string;
  /** Resolved bar texts per position (override the style's text fields when given). */
  texts?: { left?: string; right?: string; inside?: string; top?: string; bottom?: string };
  /** End of the total-slack bar (late finish); drawn when `showSlack`. */
  slackEndMs?: number | null;
  /** Per-task bar formatting (MS Project "Format Bar"). */
  style?: import('@ovoproject/core').TaskBarOverride;
  outlineLevel: number;
  /** Extra tooltip lines (slack, constraint, deadline, critical predecessors), pre-formatted. */
  tooltip?: string[];
}

export type GanttLinkType = 'FS' | 'SS' | 'FF' | 'SF';

export interface GanttLink {
  fromUid: number;
  toUid: number;
  type: GanttLinkType;
  critical: boolean;
}

/** One header tier of the timescale. */
export type TimescaleUnit = 'year' | 'halfYear' | 'quarter' | 'month' | 'week' | 'day' | 'hour';

export interface ZoomLevel {
  id: string;
  top: TimescaleUnit;
  bottom: TimescaleUnit;
  /** Pixels per day at this zoom. */
  pxPerDay: number;
}

/** Working-time knowledge the renderer needs for shading; provided by the document side. */
export interface GanttCalendarInfo {
  /** True when the whole calendar day (local midnight-based) is non-working. */
  isNonWorkingDay: (dayStartMs: number) => boolean;
}

export interface GanttGestureHandlers {
  /** Bar dragged horizontally: proposed new start (snapped by the caller, not the renderer). */
  onMoveTask?: (uid: number, newStartMs: number) => void;
  /** Right edge dragged: proposed new finish. */
  onResizeTask?: (uid: number, newFinishMs: number) => void;
  /** Progress handle dragged: proposed percent (0..100). */
  onSetProgress?: (uid: number, percent: number) => void;
  /** Link drawn from one bar to another (always FS; the caller can ask for another type). */
  onLink?: (fromUid: number, toUid: number) => void;
  onSelect?: (uid: number) => void;
  onOpenTask?: (uid: number) => void;
  onLinkClick?: (link: GanttLink, clientX: number, clientY: number) => void;
}

export interface GanttChartProps extends GanttGestureHandlers {
  rows: GanttRow[];
  links: GanttLink[];
  zoom: ZoomLevel;
  /** Leftmost instant of the chart (x = 0). */
  originMs: number;
  /** Rightmost instant to allow scrolling to. */
  endMs: number;
  rowHeight: number;
  headerHeight: number;
  selectedUid: number | null;
  todayMs: number | null;
  /** Project start / finish and status date lines, when known. */
  projectStartMs?: number | null;
  projectFinishMs?: number | null;
  statusDateMs?: number | null;
  calendar: GanttCalendarInfo;
  /** Vertical scroll position shared with the table (controlled). */
  scrollTop: number;
  onScrollTop: (top: number) => void;
  /** Locale tag for the timescale labels, e.g. "lv-LV". */
  localeTag: string;
  /** Monday or Sunday week start for the week tier. */
  weekStartsOn: 0 | 1;
  showBaseline?: boolean;
  showCritical?: boolean;
  showLinks?: boolean;
  showLabels?: boolean;
  showSlack?: boolean;
  /** Bar styles by kind (task, critical, summary, milestone, manual, inactive, progress, baseline, slack, deadline, group). */
  barStyles?: Partial<Record<import('@ovoproject/core').BarKind, import('@ovoproject/core').BarStyle>>;
}

/** Imperative handle exposed by `GanttChart` through `ref`. */
export interface GanttChartHandle {
  /** Scrolls horizontally so `ms` is at the left edge or in the centre of the view. */
  scrollToMs: (ms: number, align: 'start' | 'center') => void;
  /** Scrolls vertically so the row with this index is at the top (also reports via onScrollTop). */
  scrollToRow: (index: number) => void;
  getScrollLeft: () => number;
  setScrollLeft: (x: number) => void;
}
