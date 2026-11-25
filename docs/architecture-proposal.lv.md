# OvoProject – arhitektūras priekšlikums (0. fāze, 2026-11-25)

Statuss: **gaida īpašnieka apstiprinājumu**. Pēc apstiprinājuma šis dokuments tiek pārrakstīts angliski kā `docs/architecture.md`.

## 1. Steks – tas pats, kas OvoTask, plus Java "failu tilts"

| Slānis | Izvēle | Kāpēc |
| --- | --- | --- |
| Valoda / rīki | TypeScript 5.9, Node 26, pnpm, Vite 7, Vitest, ESLint 9 + Prettier (tie paši konfigi kā OvoTask) | Viena koda bāze macOS + Windows; komanda un stils jau zināms |
| UI | React 19, Tailwind 4 + Radix primitīvi, Zustand, TanStack Virtual, lucide ikonas, Inter / JetBrains Mono, OvoTask krāsu tokeni (`styles.css`) | Tas pats izskats kā OvoTask; virtualizācija vajadzīga 5000 rindām |
| Desktop apvalks | Tauri 2 (kā OvoTask `apps/desktop`), Rust tikai apvalkā | Mazs instalators, auto-update, viens CI (OvoTask `desktop.yml` jau būvē macOS + Windows) |
| Ganta renderēšana | HTML Canvas (ne SVG/DOM) ar virtualizētu tabulu blakus, sinhrona ritināšana | 5000 uzdevumi × atkarību līnijas DOM nespēj bez aizkaves |
| Failu formāti | **Java sidecar `filebridge`** (JDK 21 jlink ~45 MB, MPXJ 16.x) ko Tauri palaiž kā procesu un runā JSON pa stdin/stdout | MPXJ eksistē tikai Java/.NET/Python(JVM) – JS porta nav. Sidecar ir vienīgais veids palikt pie OvoTask steka un lietot MPXJ |
| .mpp rakstīšana | Adapteris `AsposeMppWriter` tajā pašā sidecar (Aspose.Tasks for Java), slēdzis konfigurācijā; bez licences → XML + paziņojums | Prasība 3. sadaļā |
| i18n | i18next + ICU, tā pati failu struktūra kā OvoTask (`locales/<lng>/<ns>.json`), paritātes tests | Valodas: **lv, en, ru, uk, ro, nl** |
| Datu glabāšana | Dokumenta modelis atmiņā; fails uz diska. Nav datubāzes | Plānotājs ir failu aplikācija (kā Project Plan 365) |

Alternatīvas, ko noraidu: (a) JavaFX/Compose desktop – MPXJ bez sidecar, bet pilnīgi cits steks un UI; (b) .NET/Avalonia ar MPXJ.NET + Aspose .NET – viens process, bet arī cits steks un Mac UI vājāks. Abas zaudē OvoTask koda/dizaina pārnesi.

## 2. Repozitorija struktūra

```
ovoproject/
  apps/desktop/           Tauri 2 apvalks (sidecar palaišana, failu dialogi, drukāšana)
  apps/web/               React UI (tiek iebūvēts Tauri; dev režīmā darbojas pārlūkā)
  apps/filebridge/        Java 21 + MPXJ: read(mpp|mpt|xml|mpx) -> JSON, write(MSPDI), AsposeMppWriter
  packages/core/          Datu modelis (MS Project jēdzieni), plānošanas dzinējs, kalendāri, undo/redo, Zod shēmas
  packages/ovotask/       OvoTask API klients (ģenerēts no OvoTask docs/openapi.json), lauku atbilstība, diff/merge
  packages/shared/        i18n katalogi, formatēšana (Intl), kopīgas utilītas
  samples/                ProjectGrindu2026_10_ver1.mpp (+ nākotnē testu .xml/.mpx)
  tools/mpxj-inspect/     Vienreizlietojamie izpētes rīki
  docs/
```

## 3. Datu modelis (`packages/core`) – MS Project jēdzieni 1:1

- **Project**: nosaukums, start/finish, statusa datums, scheduleFrom, noklusētais kalendārs, valūta, stundas/dienā, minūtes/nedēļā, dienas/mēnesī, noklusētais uzdevuma tips, kritiskā slack robeža, pielāgoto lauku definīcijas (alias, lookup), baseline datumi 0–10.
- **Task**: id (rinda), uniqueId, guid, name, outlineLevel, wbs, parentUid, summary, milestone, active, taskMode (auto/manual), type (fixed units/duration/work), effortDriven, duration (**minūtēs** + rādīšanas vienība), start/finish, early/late start/finish, totalSlack/freeSlack, constraintType + constraintDate, deadline, percentComplete, percentWorkComplete, actualStart/Finish/Duration/Work/Cost, remaining*, work, cost, fixedCost, fixedCostAccrual, priority, notes (teksts), hyperlink, calendarUid, estimated, critical, **baseline[0..10]** {start, finish, duration, work, cost}, **custom**: text1–30, number1–20, date1–10, flag1–20, cost1–10, duration1–10, start1–10, finish1–10, outlineCode1–10. Tukšās rindas – Task ar `blank=true`.
- **Relation**: predecessorUid, successorUid, type FS/SS/FF/SF, lag (minūtēs + vienība, var būt negatīvs, arī elapsed).
- **Resource**: uniqueId, name, type work/material/cost, initials, email, group, maxUnits, costRateTables A–E (likmes ar datumiem), costPerUse, accrueAt, calendarUid, materialLabel, custom lauki.
- **Assignment**: taskUid, resourceUid, units, work, actualWork, remainingWork, start/finish, delay, workContour, cost, baseline work/cost, timephased dati (lasīti, saglabāti, 4. fāzē – rediģējami).
- **Calendar**: uniqueId, name, baseCalendarUid, weekDays[7] {type working/nonworking/default, hours[]}, exceptions[] {name, from, to, working, hours[], recurrence}, workWeeks[].
- **View state** (mūsu, ne MS Project): kolonnas, platumi, zoom, filtrs, grupēšana, sakļautie uzdevumi – glabājas tikai `.ovoproj`.

Ilgumi un lag glabājas minūtēs, datumi kā lokālie `LocalDateTime` bez laika joslas (tā dara MS Project) – tas ļauj precīzi reproducēt 09:02:24 tipa beigu laikus.

## 4. Plānošanas dzinējs (`packages/core/scheduler`)

- Forward pass (early dates) un backward pass (late dates) pa topoloģiski sakārtotu grafu; ciklu noteikšana.
- Kalendāra aritmētika: `addWorkingMinutes(date, minutes, calendar)`, `workingMinutesBetween`; uzdevuma kalendārs → resursa kalendārs → projekta kalendārs (MS Project prioritāte).
- Ierobežojumi: ASAP, ALAP, SNET, SNLT, FNET, FNLT, MSO, MFO; deadline neietekmē datumus, tikai indikatoru un slack.
- Kopsavilkumi: start = min, finish = max bērniem; % izpilde svērta pēc ilguma; summary saites (12 gab. paraugā) atbalstītas.
- Manuāli plānotie uzdevumi netiek pārrēķināti, bet piedalās kā priekšteči.
- Darbs/vienības/ilgums trīsstūris atbilstoši task type; effort-driven.
- Kritiskais ceļš: totalSlack ≤ robeža; free slack.
- Pārrēķins pēc katras izmaiņas inkrementāli (tikai skartā apakšgrafa daļa); mērķis < 50 ms 5000 uzdevumiem.
- Testi: (1) vienību testi ar rokām izrēķinātiem rezultātiem katram saites tipam, lag, ierobežojumam, kalendāra izņēmumam; (2) **referen­ces tests pret paraugu** – pārrēķina 507 uzdevumus un salīdzina ar .mpp saglabātajiem start/finish/slack (pieļaujamā nobīde 1 min).

## 5. Failu slānis

```
ProjectFileReader  .mpp .mpt .xml(MSPDI) .mpx  -> filebridge (MPXJ UniversalProjectReader) -> MPXJ JSON -> core modelis
ProjectFileWriter  interface { canWrite(format), write(doc, path) }
  MspdiWriter      vienmēr: core -> JSON -> filebridge -> MPXJ MSPDI
  AsposeMppWriter  ja licence: ja dokuments atvērts no .mpp, filebridge ielādē oriģinālu ar Aspose, uzliek izmaiņas (diff pa uniqueId) un saglabā -> skati/formatējums paliek
  OvoprojWriter    .ovoproj = JSON (core modelis + view state), bezzudumu, noklusētais "Save"
```

- Pirms pārrakstīšanas vienmēr `<fails>.bak`.
- "Save as MPP" bez Aspose licences → dialogs: saglabāt kā XML, ar paskaidrojumu.
- Round-trip tests CI: samples/*.mpp → XML → lasīt → salīdzināt (jau tagad 0 datumu atšķirību ar tīru MPXJ, skat. `sample-analysis.lv.md`).
- Sidecar protokols: viena rinda JSON uz stdin → viena rinda JSON uz stdout (`{op:"read", path}`, `{op:"writeMspdi", path, project}`, `{op:"writeMpp", path, project, basePath}`), lieli projekti pa straumi. Laiks: .mpp 507 uzdevumi nolasās ~1 s (JVM starts ieskaitot), tāpēc sidecar paliek dzīvs visu sesiju.
- Licences atslēga Aspose – `~/.config/ovoproject/aspose.lic` (Win: `%APPDATA%`), nekad kodā.

## 6. OvoTask integrācija (`packages/ovotask`)

OvoTask fakti (no repozitorija izpētes): REST `/api/v1`, Bearer personīgais API tokens (scopes read/write/admin), kursoru lapošana, `If-Match` versijas, OpenAPI `docs/openapi.json` (303 operācijas), webhooks. Uzdevumam ir `startAt`, `dueAt`, `dueHasTime`, `assigneeId`, `completed` (bool), `priority`, `kind` (task/milestone/approval), `parentTaskId` (neierobežots dziļums), `task_dependency` **tikai finish_to_start + lagDays**, pielāgotie lauki (text/number/date/…) org bibliotēkā, nav `externalId` kolonnas (imports lieto slēptu teksta lauku "Import ID"), nav % izpildes uzdevumam.

Lauku atbilstība (priekšlikums):

| OvoProject | OvoTask | Piezīme |
| --- | --- | --- |
| name | title | |
| notes | description (Tiptap) | teksts → paragrāfi |
| start | startAt | datums bez laika |
| finish | dueAt (`dueHasTime=false`) | |
| milestone | kind = milestone | |
| percentComplete | completed = (100 %); pārējais → pielāgots lauks number "Percent complete" (jāizveido org bibliotēkā) | OvoTask pusē nav % |
| assignments → resource | assigneeId (1. piešķīrums pēc e-pasta → lietotājs), pārējie → collaborators | resursi bez e-pasta → neatbilst, rādām konfliktā |
| WBS hierarhija | parentTaskId ķēde; 1. līmenis → projekta sadaļas (section) pēc izvēles | |
| FS saites + lag | task_dependency finish_to_start + lagDays | SS/FF/SF **nav** pārnesamas – eksportā tās izlaižam un uzskaitām priekšskatījumā |
| Text30 "OvoTaskID" | task.id (UUID) | brīvs paraugā; alias rakstās arī .mpp/XML |
| – | slēpts pielāgots lauks "OvoProject GUID" = task.guid | pretējā virziena saite, lai imports atpazīst uzdevumus, kuriem Text30 vēl tukšs |

Process: izvēlies OvoTask organizāciju/projektu → ielādē uzdevumus (`GET /orgs/{org}/tasks?projectId=…&include=dependencies`) → diff pēc OvoTaskID/GUID → priekšskatījums (jauni / mainīti / dzēsti / konflikti ar "kura puse uzvar" uz katra lauka) → piemērošana ar `If-Match`; atkārtots imports/eksports atjauno, nedublē. Testēšana pret **lokālu OvoTask dev serveri** (`pnpm dev:api` no ovotask repozitorija, demo organizācija) – produkcija netiek aiztikta. OvoTask repozitorijā izmaiņas nav vajadzīgas; API pietiek. Rezerve: JSON/CSV eksports OvoTask importa vedņa formātā (`external_id` kolonna = OvoProject GUID).

## 7. Skati (5. fāze)

Gantt Chart, Tracking Gantt (baseline joslas), Task Sheet, Resource Sheet, Task Usage, Resource Usage (timephased režģis), Network Diagram (automātisks izkārtojums pa līmeņiem), Calendar, Timeline. Filtri/grupēšana/kārtošana ar OvoTask filtru modeļa stilu; kolonnu izvēle no visiem Task laukiem ieskaitot pielāgotos.

## 8. Fāzes (katrai – darbojošs rezultāts, LV pārskats, apstiprinājums pirms nākamās)

| # | Saturs | Rezultāts |
| --- | --- | --- |
| 1 | Repo, pnpm workspace, Tauri apvalks, `core` modelis + Zod, i18n 6 valodās (lv/en pilni, pārējie – struktūra), undo/redo karkass, **filebridge read-only** (.mpp → modelis), lai no pirmās dienas strādājam ar īsto plānu | Lietotne atver paraugu un rāda uzdevumu tabulu |
| 2 | Uzdevumu tabula + Canvas Gantt, sinhronā ritināšana, zoom, WBS indent/outdent, sakļaušana, saites FS/SS/FF/SF ar vilkšanu, ierobežojumi, plānošanas dzinējs ar testiem un references testu pret paraugu | Rediģējams plāns, datumi sakrīt ar Project |
| 3 | Failu slānis pilnībā: XML/.mpx atvēršana, MSPDI saglabāšana, .bak, round-trip tests CI, `ProjectFileWriter` saskarne, `AsposeMppWriter` (pēc licences apstiprinājuma) | Saglabātais fails atveras Project Plan 365 |
| 4 | Kalendāri (izņēmumi, darba nedēļas), resursi (work/material/cost, likmes), piešķīrumi, darbs/izmaksas, pārslodze | Resource Sheet, izmaksas |
| 5 | Kritiskais ceļš, slack, baseline 0–10 + Tracking Gantt, pārējie skati, filtri/grupēšana/kārtošana, pielāgotie lauki UI | Visi skati |
| 6 | OvoTask imports/eksports ar priekšskatījumu, ID sasaiste, konflikti | Divvirzienu apmaiņa pret dev serveri |
| 7 | Druka/PDF, Excel/CSV eksports, copy/paste ar Excel, meklēšana, instalatori macOS (dmg, notarizēts) un Windows (NSIS/MSI) caur GitHub Actions | Izplatāma 1.0 |

Veiktspējas mērķis (5000 uzdevumi bez aizkaves) tiek mērīts no 2. fāzes ar sintētisku testa failu.
