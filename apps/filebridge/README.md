# OvoProject file bridge

A small Java 21 program that reads Microsoft Project files with [MPXJ](https://www.mpxj.org/)
and prints them as the OvoProject document JSON — exactly the shape defined by the Zod schemas in
`packages/core/src/model/*.ts` (`ProjectDocumentSchema`) — and writes such documents back as
MSPDI XML (and, with the optional Aspose adapter, as `.mpp`). The web app and the Tauri desktop
shell never parse `.mpp` files themselves; they talk to this bridge.

Supported input: `.mpp` / `.mpt` (Project 98 – 2021/365), MSPDI `.xml` and `.mpx`, detected by
MPXJ's `UniversalProjectReader`. Output is one compact UTF-8 JSON document per file.

Supported output: MSPDI `.xml` (MPXJ, always) and `.mpp` (only when the `aspose` profile is built
and a licence is present, see [Writing .mpp files](#writing-mpp-files)).

## Modes

The fat jar `target/filebridge.jar` has five modes. Stdout is reserved for protocol output;
everything else (logs, the "listening" line) goes to stderr.

### `read <path>`

Reads one file and writes the document JSON to stdout, exit code 0. On failure it writes
`{"error":{"code":"...","message":"..."}}` to stdout and exits with 1. Codes: `FILE_NOT_FOUND`,
`FILE_NOT_READABLE`, `UNSUPPORTED_FORMAT`, `READ_ERROR`, `MAPPING_ERROR`, `INVALID_REQUEST`.

### `write <format> <out-path> <document.json> [sourcePath]`

Writes the document JSON file to `out-path` (`format` = `mspdi` or `mpp`) with the backup rule
below and prints `{"ok":true,"bytes":N,"backup":"<out-path>.bak"|null}`; on failure
`{"error":{"code":"...","message":"..."}}` and exit code 1. `sourcePath` is the original `.mpp` the
document was read from; it is only used by the `.mpp` adapter.

### `capabilities`

Prints what this build can do:

```json
{"ok":true,"read":["mpp","mpt","xml","mpx"],"write":{"mspdi":true,"mpp":false,"mppReason":"ADAPTER_MISSING"},"mpxj":"16.11.0"}
```

`write.mppReason` is `ADAPTER_MISSING` (default build, no Aspose adapter) or `LICENSE_MISSING`
(adapter built, no valid licence file); it is absent when `write.mpp` is `true`.

### `stdio`

JSON-lines protocol used by the desktop shell. Each stdin line is a request; each response is one
line. The bridge runs until stdin closes.

```
→ {"id":1,"op":"ping"}
← {"id":1,"ok":true,"pong":true}
→ {"id":"abc","op":"read","path":"/path/to/plan.mpp"}
← {"id":"abc","ok":true,"document":{ ...ProjectDocument... }}
← {"id":"abc","ok":false,"error":{"code":"FILE_NOT_FOUND","message":"file not found: ..."}}
→ {"id":2,"op":"capabilities"}
← {"id":2,"ok":true,"read":["mpp","mpt","xml","mpx"],"write":{"mspdi":true,"mpp":false,"mppReason":"ADAPTER_MISSING"},"mpxj":"16.11.0"}
→ {"id":3,"op":"write","format":"mspdi","path":"/abs/plan.xml","document":{ ...ProjectDocument... }}
← {"id":3,"ok":true,"bytes":812345,"backup":"/abs/plan.xml.bak"}
→ {"id":4,"op":"write","format":"mpp","path":"/abs/plan.mpp","sourcePath":"/abs/original.mpp","document":{...}}
← {"id":4,"ok":false,"error":{"code":"ADAPTER_MISSING","message":"the Aspose .mpp adapter is not part of this build"}}
→ {"id":5,"op":"export","format":"mspdi","document":{ ...ProjectDocument... }}
← {"id":5,"ok":true,"content":"<?xml version=\"1.0\" encoding=\"UTF-8\"?>..."}
```

`id` is echoed back unchanged (any JSON value). Unknown ops answer `UNKNOWN_OP`, unparsable lines
`INVALID_REQUEST` with `id: null`.

Write-side error codes: `UNSUPPORTED_FORMAT` (anything but `mspdi`/`mpp`; `export` accepts only
`mspdi`), `INVALID_DOCUMENT` (no `document` object, no `tasks` array, wrong top-level types, or an
unreadable document file on the CLI), `WRITE_ERROR` (I/O or MPXJ failure; the target is left
untouched), `LICENSE_MISSING` / `ADAPTER_MISSING` for `mpp`. `MAPPING_ERROR` is answered when the
importer hits an unexpected runtime error.

#### Backup rule

`write` never writes into the target directly:

1. If `path` already exists it is copied to `<path>.bak` (an older `.bak` is overwritten).
2. The new file is written to `<path>.tmp-ovoproject` in the same directory.
3. The temporary file is moved over `path` (atomic where the file system supports it).

If anything fails before step 3 the previous file is untouched and the temporary file is deleted.
The response carries `backup: "<path>.bak"` when a backup was made, otherwise `backup: null`.

### `serve [port]`

HTTP server bound to `127.0.0.1` (default port `4711`), for the browser dev mode. Prints
`listening on http://127.0.0.1:<port>` to stderr when ready.

| Endpoint                            | Body                                                     | Response                                                 |
| ----------------------------------- | -------------------------------------------------------- | -------------------------------------------------------- |
| `GET /health`                       | –                                                        | `{"ok":true,"version":"<mpxj version>"}`                 |
| `GET /capabilities`                 | –                                                        | the `capabilities` object (see above)                    |
| `POST /read`                        | `{"path":"/abs/file.mpp"}`                               | the document JSON                                        |
| `POST /read-bytes?name=<file name>` | raw file bytes                                           | the document JSON                                        |
| `POST /write`                       | `{"format":"mspdi","path":"/abs/out.xml","document":{...},"sourcePath":"..."}` | `{"ok":true,"bytes":N,"backup":"...|null"}` |
| `POST /export?format=mspdi`         | the document JSON                                        | `application/xml` bytes (`Content-Disposition: attachment; filename="<title>.xml"`) |

`/read-bytes` derives the format from the extension of `name`, writes the bytes to a temporary file,
reads it and deletes it. `/export` is what the browser uses to download an MSPDI file without
touching the disk; `/write` applies the backup rule described under `stdio`. Errors use the same
`{"error":{code,message}}` envelope with 400 (bad request), 404 (file not found), 422 (unreadable
file, unsupported format, invalid document), 501 (`LICENSE_MISSING` / `ADAPTER_MISSING`) and 500.
CORS headers are added for any `http://localhost:*` / `http://127.0.0.1:*` origin and `OPTIONS`
preflights are answered with 204.

## Mapping notes

- Dates are wall-clock `YYYY-MM-DDTHH:mm:ss`; calendar dates `YYYY-MM-DD`; times `HH:mm`
  (`24:00` for a range ending at midnight).
- Durations are `{minutes, unit}`; minutes are working minutes computed with the project's
  minutes-per-day/week settings, calendar minutes for elapsed units (`e*`), and the raw value for
  the percentage lag units (`%`, `e%`).
- Every task row with a unique id is emitted in ID order, including the project summary task
  (uid 0, outline level 0) and blank rows (`blank: true`, empty name).
- Resources without a name (MPXJ's placeholder) and assignments without a resource are skipped.
- A baseline key (`"0"`..`"10"`) is present only when a date is set or a number/duration is
  non-zero; custom values are emitted only for fields MPXJ reports as populated anywhere in the file.
- Cost rate tables are emitted as five arrays (A..E) when at least one has a non-default entry,
  otherwise `[]`.
- Timephased data is not exported in this phase.

## Writing notes (document → MSPDI)

`Importer` is the inverse of `Mapper`: it rebuilds an MPXJ `ProjectFile` from the document and
`MSPDIWriter` serialises it. Options chosen for Microsoft Project 2016/365 and Project Plan 365:
`setMicrosoftProjectCompatibleOutput(true)` (MS Project-readable rather than strictly
schema-compliant durations), `setSaveVersion(SaveVersion.Project2016)` (`<SaveVersion>14</SaveVersion>`,
new-style calendar exceptions plus the legacy Project 2003 day entries) and
`setWriteTimephasedData(false)` (MS Project regenerates timephased data from the assignments; the
document does not carry it). The project property `FileApplication` is set to `OvoProject`.

- Tasks are created in row order; the hierarchy comes from `parentUid` (the project summary task
  uid 0 is written with `<OutlineLevel>0</OutlineLevel>`, blank rows as `<IsNull>1</IsNull>`). All
  ids (`uid`, `id`, calendar/resource/assignment uids) are kept; a missing or duplicate uid gets a
  fresh one above the maximum.
- Durations are converted from working minutes back into the stored display unit with the
  project's minutes-per-day/week and days-per-month; elapsed units use calendar factors, `%` and
  `e%` are kept as entered.
- Unknown enum strings (`constraintType`, `type`, `mode`, units, contours, ...) fall back to the
  schema defaults instead of failing.
- Known round-trip losses in the MSPDI format: project-level `baselineDates` (no element in
  MSPDI), `source`/`sourceApplication` (reports `OvoProject`), a derived calendar that no resource
  uses (MPXJ's "Unnamed Resource" placeholder) is flattened into a base calendar, and `expanded`
  is not stored by MPXJ's writer. Everything the round-trip test compares (`RoundTripTest`) is
  identical for the sample file.

## Writing .mpp files

MPXJ cannot write binary `.mpp` files. The bridge has an `MppWriter` SPI; the only implementation
is `eu.ovoproject.filebridge.aspose.AsposeMppWriter`, built on the commercial
[Aspose.Tasks for Java](https://products.aspose.com/tasks/java/) library. It is **not part of the
default build**: its sources live in `src/aspose/java` and are compiled only with the `aspose`
Maven profile, which adds the `com.aspose:aspose-tasks` dependency from
`https://releases.aspose.com/java/repo/`.

```bash
mvn -Paspose package          # needs network access to the Aspose repository
```

At runtime `MppWriters.load()` looks the class up by reflection; without it `capabilities` reports
`write.mpp = false, mppReason = "ADAPTER_MISSING"`. With the adapter present the licence is loaded
from `OVOPROJECT_ASPOSE_LICENSE` (path to the `.lic` file), then `~/.config/ovoproject/aspose.lic`
(Windows: `%APPDATA%\OvoProject\aspose.lic`); without a valid licence the reason is
`LICENSE_MISSING` and no (watermarked) file is produced. When `sourcePath` points at the original
`.mpp`, the adapter opens it and applies the document's tasks, relations, resources, assignments
and calendar exceptions to it so that views and formatting survive; otherwise it builds a new
project. The adapter is best effort and has not been compiled against a licensed Aspose build here.

## Building and running

Nothing needs to be installed system-wide. Point the wrapper at your tools with environment
variables:

| Variable                | Meaning                                                                                                     |
| ----------------------- | ----------------------------------------------------------------------------------------------------------- |
| `OVOPROJECT_MAVEN`      | Path to the `mvn` executable or a Maven home. Fallback: `mvn` on PATH.                                      |
| `OVOPROJECT_JAVA_HOME`  | JDK 21+ home. Fallbacks: `JAVA_HOME`, `apps/filebridge/runtime` (jlink image, later phase), `java` on PATH. |
| `OVOPROJECT_MAVEN_REPO` | Optional local Maven repository (`-Dmaven.repo.local`).                                                     |

```bash
export OVOPROJECT_JAVA_HOME=/path/to/jdk-21/Contents/Home
export OVOPROJECT_MAVEN=/path/to/apache-maven-3.9/bin/mvn

node scripts/filebridge.mjs build                 # -> apps/filebridge/target/filebridge.jar (tests skipped)
node scripts/filebridge.mjs build --with-tests
node scripts/filebridge.mjs test
node scripts/filebridge.mjs read samples/ProjectGrindu2026_10_ver1.mpp out.json
node scripts/filebridge.mjs write mspdi out.xml out.json            # writes out.xml (+ out.xml.bak if it existed)
node scripts/filebridge.mjs capabilities
node scripts/filebridge.mjs serve 4711
node scripts/filebridge.mjs stdio
```

Or with Maven directly from this directory: `mvn package` (runs the JUnit tests against
`../../samples/ProjectGrindu2026_10_ver1.mpp`), then `java -jar target/filebridge.jar read <file>`.

Validate the output against the TypeScript schema with
`pnpm exec tsx scripts/validate-doc.ts out.json`.

## Layout

```
pom.xml                                 Maven build (shade plugin -> target/filebridge.jar)
src/main/java/eu/ovoproject/filebridge/
  Main.java                             CLI: read / write / capabilities / stdio / serve
  Bridge.java                           MPXJ reading and writing, backup rule, error codes, log4j silencing
  Mapper.java                           ProjectFile -> document JSON tree
  Importer.java                         document JSON tree -> ProjectFile (inverse of Mapper)
  MppWriter.java, MppWriters.java       .mpp writer SPI and reflective lookup of the Aspose adapter
  Json.java                             Jackson configuration and helpers
src/aspose/java/.../AsposeMppWriter.java  optional .mpp writer (profile "aspose" only)
src/test/java/.../SampleFileTest.java   Counts and spot checks on the sample file, MSPDI round trip
src/test/java/.../RoundTripTest.java    sample .mpp -> JSON -> Importer -> MSPDI -> JSON equality
src/test/java/.../ImporterTest.java     hand-written document through Importer and back
src/test/java/.../WriteOpTest.java      write op backup rule, export op, capabilities shape
```
