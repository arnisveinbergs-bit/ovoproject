# OvoProject file bridge

A small Java 21 program that reads Microsoft Project files with [MPXJ](https://www.mpxj.org/)
and prints them as the OvoProject document JSON — exactly the shape defined by the Zod schemas in
`packages/core/src/model/*.ts` (`ProjectDocumentSchema`). The web app and the Tauri desktop shell
never parse `.mpp` files themselves; they talk to this bridge.

Supported input: `.mpp` / `.mpt` (Project 98 – 2021/365), MSPDI `.xml` and `.mpx`, detected by
MPXJ's `UniversalProjectReader`. Output is one compact UTF-8 JSON document per file.

Writing files (MSPDI XML with MPXJ, `.mpp` through Aspose) is **not** part of this phase; it comes in
Phase 3.

## Modes

The fat jar `target/filebridge.jar` has three modes. Stdout is reserved for protocol output;
everything else (logs, the "listening" line) goes to stderr.

### `read <path>`

Reads one file and writes the document JSON to stdout, exit code 0. On failure it writes
`{"error":{"code":"...","message":"..."}}` to stdout and exits with 1. Codes: `FILE_NOT_FOUND`,
`FILE_NOT_READABLE`, `UNSUPPORTED_FORMAT`, `READ_ERROR`, `MAPPING_ERROR`, `INVALID_REQUEST`.

### `stdio`

JSON-lines protocol used by the desktop shell. Each stdin line is a request; each response is one
line. The bridge runs until stdin closes.

```
→ {"id":1,"op":"ping"}
← {"id":1,"ok":true,"pong":true}
→ {"id":"abc","op":"read","path":"/path/to/plan.mpp"}
← {"id":"abc","ok":true,"document":{ ...ProjectDocument... }}
← {"id":"abc","ok":false,"error":{"code":"FILE_NOT_FOUND","message":"file not found: ..."}}
```

`id` is echoed back unchanged (any JSON value). Unknown ops answer `UNKNOWN_OP`, unparsable lines
`INVALID_REQUEST` with `id: null`.

### `serve [port]`

HTTP server bound to `127.0.0.1` (default port `4711`), for the browser dev mode. Prints
`listening on http://127.0.0.1:<port>` to stderr when ready.

| Endpoint                            | Body                       | Response                                 |
| ----------------------------------- | -------------------------- | ---------------------------------------- |
| `GET /health`                       | –                          | `{"ok":true,"version":"<mpxj version>"}` |
| `POST /read`                        | `{"path":"/abs/file.mpp"}` | the document JSON                        |
| `POST /read-bytes?name=<file name>` | raw file bytes             | the document JSON                        |

`/read-bytes` derives the format from the extension of `name`, writes the bytes to a temporary file,
reads it and deletes it. Errors use the same `{"error":{code,message}}` envelope with 400/404/422/500.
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
  Main.java                             CLI: read / stdio / serve
  Bridge.java                           MPXJ reading, error codes, log4j silencing
  Mapper.java                           ProjectFile -> document JSON tree
  Json.java                             Jackson configuration and helpers
src/test/java/.../SampleFileTest.java   Counts and spot checks on the sample file, MSPDI round trip
```
