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
- For the desktop shell only: Rust stable (`rustup`) and the Tauri 2 prerequisites.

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

Desktop shell (needs Rust): `pnpm desktop:dev`. The shell finds `java` through
`OVOPROJECT_JAVA_HOME`, `JAVA_HOME`, a bundled runtime, then the PATH, and
`filebridge.jar` as a bundled resource or in `apps/filebridge/target`.

## Checks

```bash
pnpm typecheck
pnpm lint
pnpm test                  # Vitest: core, shared, web
pnpm test:bridge           # JUnit: reads the sample plan and checks counts
pnpm exec tsx scripts/validate-doc.ts out.json   # validate bridge output against the schema
```

## Files

- Native format: `.ovoproj` (JSON, the whole model plus view state). Saving over an existing
  file first copies it to `<name>.bak`.
- Opening: `.mpp`, `.mpt`, `.xml` (MSPDI), `.mpx` through the bridge.
- Saving as Project XML and `.mpp` (Aspose adapter) is planned for Phase 3.

## Conventions

Code, comments, commits and docs are in English; reports to the owner are in Latvian.
Prettier (`.prettierrc`) and ESLint (flat configs) as in OvoTask. Small, descriptive commits.
