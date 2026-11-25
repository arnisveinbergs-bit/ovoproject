# Gantt renderer

Canvas-based, MS Project style Gantt chart. It is deliberately dumb: it draws the `rows` and
`links` it is given and reports gestures through callbacks. It never imports the store or the
scheduler; the contract lives in `types.ts`.

## Files

| File              | Purpose                                                                              |
| ----------------- | ------------------------------------------------------------------------------------ |
| `types.ts`        | Shared contract (`GanttRow`, `GanttLink`, `ZoomLevel`, `GanttChartProps`, `GanttChartHandle`). |
| `timescale.ts`    | Pure helpers: `ZOOM_LEVELS`, `msToX`/`xToMs`, `tierCells`, `snapMs`, `zoomIn`/`zoomOut`/`fitZoom`. |
| `geometry.ts`     | Pure helpers: bar rectangles, link routing, hit-testing, theme palette.               |
| `GanttChart.tsx`  | The component (default export, `forwardRef`).                                        |
| `index.ts`        | Public re-exports.                                                                   |

## Time model

All times are "local epoch milliseconds": a wall-clock date interpreted as UTC (see
`@ovoproject/core` `localToMs`). Only `Date.UTC` / `getUTC*` are used and every
`Intl.DateTimeFormat` is pinned to `timeZone: 'UTC'`, so nothing shifts with DST.

- `x = msToX(ms, originMs, zoom.pxPerDay)` – `originMs` is the instant at `x = 0`.
- The scrollable width is `msToX(endMs)`. Pick `originMs` a little before the earliest
  date you want visible (e.g. project start minus a week, snapped to a unit start) and
  `endMs` a little after the latest finish. Re-centre with `scrollToMs` when the zoom changes.
- `ZOOM_LEVELS` runs coarsest → finest (1.5 px/day years/quarters … 72 px/day days/hours).
  `fitZoom(spanMs, availablePx)` picks the finest level whose span fits.
- Non-working day shading is drawn only when `pxPerDay >= 4` and uses `calendar.isNonWorkingDay(dayStartMs)`.

## Layout and scrolling

- Header: `headerHeight` px, two tiers (`zoom.top` above `zoom.bottom`), its own canvas.
- Body: `overflow: auto` div with a spacer of the full chart size and a single canvas that
  covers the visible area. Only rows in view (and links touching them) are drawn; redraws are
  coalesced with `requestAnimationFrame`; `devicePixelRatio` is honoured.
- Vertical scrolling is **controlled**: the component sets the body's `scrollTop` from the
  `scrollTop` prop and calls `onScrollTop(top)` when the user wheels or drags the scrollbar.
  Use the same `rowHeight` as the table (28 px) so rows stay aligned.
- Plain wheel → `onScrollTop`; Shift + wheel → horizontal; Ctrl/Cmd + wheel is **not**
  handled (the parent zooms).

### Imperative handle (`GanttChartHandle`)

`scrollToMs(ms, 'start' | 'center')`, `scrollToRow(index)` (also reports via `onScrollTop`),
`getScrollLeft()`, `setScrollLeft(x)`.

## Drawing

Colours come from the CSS tokens in `styles.css` (`--accent`, `--border`, `--fg`, …) read via
`getComputedStyle`; the palette is re-read when the `dark` class toggles.

- Task bar: rounded, accent (danger when `showCritical && critical`), progress as a thin dark
  inner bar; inactive → dashed outline, dimmed fill; manual → lighter fill, darker outline.
- Summary: thick fg bar with downward end caps. Milestone: diamond at `startMs`.
- Baseline (`showBaseline`): thin grey bar under the task bar. Deadline: green down-arrow.
- Label (`showLabels`): `row.label` right of the bar. Selected row: accent-soft highlight.
- Lines: bottom tier (light), top tier (border), row separators, today (dashed, success),
  project start/finish and status date (dotted, muted).
- Links (`showLinks`): orthogonal MS Project routing with an arrowhead at the successor;
  critical links in danger colour; hovered link highlighted.

## Gestures

| Gesture                                                        | Callback                       |
| -------------------------------------------------------------- | ------------------------------ |
| Click a bar / empty row area                                   | `onSelect(uid)`                |
| Double-click a bar                                             | `onOpenTask(uid)`              |
| Drag a bar body (not summaries)                                | `onMoveTask(uid, newStartMs)`  |
| Drag the right 6 px of a bar (not summaries / milestones)      | `onResizeTask(uid, newFinishMs)` |
| Drag the circular link handle (right of a hovered bar) or Alt-drag the bar onto another bar | `onLink(fromUid, toUid)` |
| Drag the small triangle under the bar's progress end           | `onSetProgress(uid, percent)`  |
| Click a link                                                   | `onLinkClick(link, clientX, clientY)` |

Move/resize values are snapped with `snapMs` to whole days (whole hours at the days/hours
zoom); the caller applies working-time rules. While dragging, a translucent ghost bar and a
small canvas tag (new start date / duration in days / percent) follow the pointer. Hovering a
bar shows an HTML tooltip (name, start, finish, percent) using the existing `tasks:column.*`
keys. Cursors: `move` on the bar, `ew-resize` on the right edge and progress handle,
`crosshair` on the link handle, `alias` while drawing a link, `pointer` on a link.
