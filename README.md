# OvoProject

OvoProject is a project planning application in the spirit of Microsoft Project / Project Plan 365:
task table and Gantt chart, WBS hierarchy, dependencies (FS/SS/FF/SF with lag), constraints,
calendars, resources, critical path and baselines. It opens and saves Microsoft Project files and
exchanges tasks with [OvoTask](https://github.com/arnisveinbergs-bit/ovotask).

**Status:** Phase 1 (architecture, data model, skeleton, i18n, read-only file opening) — see
[docs/architecture-proposal.lv.md](docs/architecture-proposal.lv.md) for the plan and
[docs/sample-analysis.lv.md](docs/sample-analysis.lv.md) for what the sample plan contains.

## How it is built

| Part | Technology |
| --- | --- |
| `apps/web` | React 19, Vite 7, Tailwind 4, TanStack Virtual, i18next (lv, en, ru, uk, ro, nl) |
| `apps/desktop` | Tauri 2 shell for macOS and Windows; starts the file bridge as a child process |
| `apps/filebridge` | Java 21 + [MPXJ](https://www.mpxj.org): reads `.mpp`, `.mpt`, Project XML, `.mpx` into the OvoProject JSON model (writing follows in Phase 3) |
| `packages/core` | Data model (MS Project concepts) as Zod schemas, durations, outline helpers, document session with undo/redo |
| `packages/shared` | Product configuration, i18n catalogs, Intl-based formatting |
| `samples/` | `ProjectGrindu2026_10_ver1.mpp`, the primary test file |

Everything the user sees goes through the i18n catalogs (`packages/shared/src/i18n`), with
identical keys in all six languages enforced by a test.

## Requirements

- Node 26 (through nvm) and pnpm 12 (`corepack` or `npm i -g pnpm`).
- Java 21 (a JDK, e.g. Eclipse Temurin) and Maven 3.9 for the file bridge. Neither has to be on
  the PATH: set `OVOPROJECT_JAVA_HOME` (or `JAVA_HOME`) and `OVOPROJECT_MAVEN` (path to `mvn`).
- For the desktop shell only: Rust stable (`rustup`, e.g. `export PATH="$HOME/.cargo/bin:$PATH"`) and the Tauri 2 prerequisites (Xcode command line tools on macOS).

## Development

```bash
source ~/.nvm/nvm.sh
pnpm install
pnpm build:bridge          # builds apps/filebridge/target/filebridge.jar (Maven)
pnpm dev:bridge            # file bridge on http://127.0.0.1:4711 for the browser
pnpm dev                   # web app on http://localhost:5174
```

In the browser the app opens `.ovoproj` files on its own and sends Microsoft Project files to
the bridge. While developing, `http://localhost:5174/?open=/absolute/path/to/plan.mpp` opens a
file by path through the bridge.

Desktop shell (needs Rust): `pnpm desktop:dev`, or a debug bundle with
`pnpm --filter @ovoproject/desktop exec tauri build --debug --bundles app` (result under
`apps/desktop/src-tauri/target/debug/bundle/macos/OvoProject.app`; launch it with
`open --env OVOPROJECT_JAVA_HOME=<jdk> -a <app> plan.mpp`). The shell finds `java` through
`OVOPROJECT_JAVA_HOME`, `JAVA_HOME`, a bundled runtime, then the PATH, and
`filebridge.jar` as a bundled resource or in `apps/filebridge/target`. Files passed by the OS
(file associations, `open -a`) are opened on start.

## Checks

```bash
pnpm typecheck
pnpm lint
pnpm test                  # Vitest: core, shared, web
pnpm test:bridge           # JUnit: reads the sample plan and checks counts
pnpm exec tsx scripts/validate-doc.ts out.json   # validate bridge output against the schema
```

## Resources and calendars

- The toolbar switches between the Gantt Chart and the Resource Sheet. Resources have a type
  (work, material, cost), rates typed as `60/h` or `480/d`, max units and a base calendar;
  each work resource gets its own derived calendar for personal exceptions.
- Assign resources in the task table's Resource names column (`Anna[50%]; Steel[10]; Bob`,
  unknown names become new work resources) or in Task information → Resources.
- Work = duration × units on the resource calendar; cost = work × rate plus cost per use and
  the task's fixed cost, rolled up to summaries. Over-allocated resources and their tasks show
  a red indicator.
- Working time (calendars, exceptions, work weeks) and project information (start, status
  date, currency, hours per day) have their own dialogs in the task toolbar.

## Views, filters and baselines

- The view bar switches between Gantt Chart, Tracking Gantt, Task Sheet, Task Usage,
  Resource Sheet, Resource Usage, Network Diagram, Calendar and Timeline.
- Filters (built-in presets, date range, using resource, custom conditions), grouping (with
  intervals) and sorting (three keys, outline kept or flattened) apply per view and are saved in
  the `.ovoproj` file together with columns and zoom.
- Columns: right-click a header to insert a column (any built-in or custom field such as
  Text30), hide it or rename a custom field; drag the header edge to resize. Custom field
  values are edited inline; aliases are written to Project XML.
- Baseline menu: set or clear baselines 0–10 for the whole project or the selected tasks;
  the Tracking Gantt shows baseline bars and variance columns against the chosen baseline.

## Formatting

- Format menu (and the row context menu): Font and colour for rows (background, text colour,
  bold/italic/underline/strikethrough), Format bar for the selected tasks (start/middle/end
  shapes, pattern, colour, bar texts) and Bar styles per category. Slack bars can be shown
  from the view bar. Custom fields can carry lookup tables and graphical indicators (Field
  settings). All of this is saved in `.ovoproj`; Project XML keeps aliases and lookup tables
  only.

## Files

- Opening: `.mpp`, `.mpt`, `.xml` (MSPDI), `.mpx` through the bridge; `.ovoproj` directly.
- Saving (Save as…): `.ovoproj` (native JSON, lossless, includes view state), Project XML
  (MSPDI, written by MPXJ, opens in Microsoft Project and Project Plan 365) and `.mpp`
  through the optional Aspose adapter. Every writer first copies an existing target to
  `<name>.bak` and writes atomically.
- Plain Save overwrites the file the plan was opened from when its format is writable;
  otherwise it opens Save as….
- `.mpp` writing is an adapter behind the `ProjectFileWriter` interface: the bridge is built
  without Aspose by default (`capabilities` reports `mpp: false`); see
  [apps/filebridge/README.md](apps/filebridge/README.md) for the `aspose` Maven profile and
  the licence file location.
- **Project Plan 365 for Mac** rejects *any* cost value in Project XML (`Error Importing from
  XML: Format_InvalidStringWithValue, 18500000.00`) when the macOS region uses a decimal comma
  (for example `en_US@rg=lv`): it formats the number and parses it back with the regional
  format. Microsoft Project's own XML fails the same way there. Save as… → XML offers **Leave
  costs out (Project Plan 365 for Mac)**, which writes no cost, rate or baseline-cost values
  (`document.export.omitCosts` for the bridge); dates, durations, links, resources and
  assignments are kept. Switching the Mac's number format to a decimal point also fixes it.
- Costs are written rounded to hundredths; roll-up costs of summary rows are left to the
  reader, and a value above 21,474,836.47 is skipped (32-bit readers).
- Round trip check: `node scripts/roundtrip.mjs samples/ProjectGrindu2026_10_ver1.mpp`
  (file → JSON → XML → JSON, field-by-field comparison).

## OvoTask

The toolbar menu **OvoTask** exchanges tasks with an OvoTask server (`packages/ovotask`).

- **Connect to OvoTask…**: server URL, a personal API token (`ovk_…`, read + write scopes)
  and the organisation. The settings live in the browser/WebView `localStorage` of this
  computer only.
- **Import from OvoTask…**: pick a project; tasks go into a new plan, to the end of the
  current plan or under the selected task. **Export to OvoTask…** / **Export selected
  tasks…**: pick an existing project or create one.
- Every run shows a **preview** first: new / changed / deleted / unchanged items with the
  differing fields, and a winner per item (Plan, OvoTask or Skip). Repeated runs update
  rather than duplicate: the OvoTask task id is kept in custom field Text30 (alias
  `OvoTaskID`), and OvoTask tasks get the custom fields `OvoProject GUID` and
  `Percent complete` (created on first export).
- Mapping: name ↔ title, notes ↔ description, start/finish ↔ startAt/dueAt (dates only),
  milestone ↔ kind, % complete ↔ completed + `Percent complete`, resources ↔ assignee and
  collaborators (matched by e-mail, then name), outline ↔ parent task, FS links with lag in
  days ↔ dependencies. SS/FF/SF links are not exported (OvoTask has finish-to-start only).
- Without API access: **Export CSV for the OvoTask import wizard** (all or selected tasks)
  and **Import OvoTask CSV…** (same columns: `external_id, title, description, start_at,
  due_at, assignee_email, parent_external_id, blocked_by, completed, kind, section`).
- Tests run against an in-memory fake server. An opt-in round trip against a local OvoTask
  development server (never production):
  `OVOTASK_LIVE=http://localhost:4000 pnpm --filter @ovoproject/ovotask test`
  (defaults to the seed user; override with `OVOTASK_EMAIL`, `OVOTASK_PASSWORD`, `OVOTASK_PROJECT`).

## Predecessor and resource pickers

Editing the **Predecessors** or **Resource names** cell (double-click, F2 or just start
typing) also opens a checklist under the cell, as in Project Plan 365: every task (indented by
outline level, with its ID) or every resource, with a filter box. Ticking adds a
finish-to-start link or a 100 % assignment, unticking removes it; each tick is one undoable
edit and the cell text updates, so typing `12SS+2d` or `Anna[50%]` in the cell keeps working.

## Native menu bar (desktop)

The desktop app has a full menu bar: File (new, open, save, save as, print, Excel/CSV
export), Edit (undo/redo, cut/copy/paste, find, task editing, task information), View (the
nine views, zoom, Gantt toggles, expand/collapse), Project (project information, working
time, recalculate, OvoTask) and Window. The web app describes the menu, with labels from its
own translations, and sends it to the Rust shell (`set_app_menu`); chosen items come back as a
`menu` event and run the same actions as the toolbar (`apps/web/src/app/menu.ts`). The menu is
rebuilt when the language or the project state changes.

## Printing, export, clipboard and find

- **Output → Print…** (⌘P / Ctrl+P): title, content (table + chart, table, chart), paper
  size, orientation, fit to page width and the timescale range. The page layout follows the
  current view: the Gantt views (and the sheets) print the visible table
  columns on the left and an image of the Gantt chart rendered by the same canvas renderer as
  the screen on the right; **Task Usage / Resource Usage** print the name / work / units / cost
  table with the timephased work cells (over-allocations tinted, every row expanded), the
  timescale split into page-wide strips; the **Network Diagram** is tiled across pages with
  whole boxes per page, painted by the same canvas painter as on screen ("fit to page width"
  shrinks the boxes down to 60 %); the **Calendar** prints one page per month of the project
  or of the chosen range, with the same lane packing and "+N more" markers as on screen; the
  **Timeline** prints its band on one page at the page width. PDF: choose “Save as PDF” in
  the system print dialog.
- **Output → Export to Excel… / CSV…**: the current table (visible columns, current filter,
  sort and grouping) as `.xlsx` with typed cells (dates, percentages, currency, flags), a
  frozen header and outline levels — optionally with a Resources sheet — or as CSV with a
  chosen separator. The writer is `apps/web/src/lib/xlsx.ts` (SpreadsheetML over `fflate`).
- **Copy / paste**: ⌘C copies the selected rows as tab-separated text (all visible columns, as
  displayed); ⌘V pastes tab-separated text from the selected cell down and to the right
  through the normal cell editors; rows past the end are appended; one undo step.
- **Find** (⌘F / Ctrl+F): searches the visible rows' cell texts in all or one column;
  Enter / Shift+Enter move between matches.

## Bundled Java runtime and installers

- `node scripts/jlink.mjs` builds a trimmed Java runtime with `jlink` from a JDK 21+
  (`OVOPROJECT_JAVA_HOME`, `JAVA_HOME` or `java` on PATH) into
  `apps/desktop/src-tauri/runtime` (ignored by git). `tauri build` ships it as a resource and
  the bridge prefers it over any Java on the machine, so installed apps need no Java.
- `.github/workflows/ci.yml` runs typecheck, lint and tests plus the Maven tests of the bridge.
- `.github/workflows/desktop.yml` builds installers for macOS (Apple silicon and Intel: `.dmg`)
  and Windows (`.exe` NSIS and `.msi`) on tag pushes `v*` (draft GitHub Release) or manually.
  Code signing and notarisation are optional and switch on with secrets: `APPLE_CERTIFICATE`,
  `APPLE_CERTIFICATE_PASSWORD`, `APPLE_SIGNING_IDENTITY`, `APPLE_TEAM_ID` and either
  `APPLE_ID` + `APPLE_PASSWORD` or `APPLE_API_ISSUER` + `APPLE_API_KEY` + `APPLE_API_PRIVATE_KEY`
  for macOS; `AZURE_TENANT_ID`, `AZURE_CLIENT_ID`, `AZURE_CLIENT_SECRET`, `AZURE_ENDPOINT`,
  `AZURE_CODE_SIGNING_NAME`, `AZURE_CERT_PROFILE_NAME` for Windows. Without them macOS builds
  are ad-hoc signed and Windows builds unsigned (fine for testing).
- The Windows job also installs the NSIS setup silently and pings the bundled bridge, so a
  packaging error (missing runtime, a path the Java launcher cannot open) fails the build.

## Unsaved changes and recent files

- Closing the window, quitting, New, Open and dropped files ask "Save changes?" when the plan has
  unsaved edits (Save / Don't save / Cancel). The desktop shell turns a close request of a dirty
  window into a question; Quit is a custom menu item for the same reason (the native one would
  terminate at once).
- File → Open recent lists the last ten files opened on the desktop (also on the start page);
  "Clear list" empties it. The list lives in the web view's localStorage.

## Several projects at once

One project per window, as in Microsoft Project. Opening a file (Open…, recent, drop, Finder)
or choosing New while the window already shows a project opens another window; a window with
nothing in it, or an untouched new plan, takes the file itself. The Window menu lists the open
windows by file name. All windows share one file-bridge process; Quit asks each window with
unsaved changes in turn.

## Conventions

Code, comments, commits and docs are in English; reports to the owner are in Latvian.
Prettier (`.prettierrc`) and ESLint (flat configs) as in OvoTask. Small, descriptive commits.
