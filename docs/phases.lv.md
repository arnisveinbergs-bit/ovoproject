# Fāžu pārskats

Plāns: `architecture-proposal.lv.md`, 8. sadaļa. Katra fāze beidzas ar darbojošos rezultātu un
īpašnieka apstiprinājumu pirms nākamās.

## 0. fāze — izpēte (2026-11-25) ✔ apstiprināta

Parauga `.mpp` analīze ar MPXJ (`sample-analysis.lv.md`), arhitektūras priekšlikums, OvoTask
steka un API izpēte. Apstiprināta ar "Jā, sākam 1. fāzi".

## 1. fāze — arhitektūra, datu modelis, skelets, i18n, faila atvēršana (2026-11-25)

Rezultāts: lietotne atver parauga plānu un rāda uzdevumu tabulu ar hierarhiju; rediģējams
nosaukums ar undo/redo; saglabāšana `.ovoproj` formātā; 6 valodas.

Izdarīts:
- pnpm monorepo (`apps/web`, `apps/desktop`, `apps/filebridge`, `packages/core`, `packages/shared`),
  tās pašas TypeScript/ESLint/Prettier konvencijas kā OvoTask.
- `packages/core`: Zod shēmas visiem MS Project jēdzieniem (projekts, uzdevumi ar visiem
  plānošanas laukiem, baseline 0–10 un pielāgotajiem laukiem Text1–30 u. c., saites FS/SS/FF/SF
  ar lag, resursi ar likmju tabulām, piešķīrumi, kalendāri ar izņēmumiem un darba nedēļām);
  ilgumi minūtēs + rādīšanas vienība; `parseDuration` ("2 ned", "3 дня", "1,5h");
  `DocumentSession` ar Immer-patch undo/redo; 12 vienību testi.
- `packages/shared`: konfigurācija, Intl formatēšana (datumi, skaitļi, ilgumi ar lokalizētām
  vienībām), i18n katalogi **lv, en, ru, uk, ro, nl** ar paritātes testu (vienādas atslēgas un
  ICU vietturi visās valodās).
- `apps/filebridge` (Java 21 + MPXJ 16.11.0): `read` / `stdio` / `serve` režīmi; MPXJ →
  mūsu JSON modelis; parauga fails nolasās ~0,4 s un validējas pret shēmu:
  517 rindas (507 nosaukti uzdevumi, 9 tukšas), 383 saites, 13 resursi, 107 piešķīrumi,
  16 kalendāri. JUnit tests uz parauga.
- `apps/web`: rīkjosla (Jauns / Atvērt / Saglabāt / Undo / Redo / Izvērst / Sakļaut / Līmenis N /
  valoda / tēma), virtualizēta uzdevumu tabula (ID, indikatori, WBS, nosaukums ar atkāpi un
  sakļaušanu, ilgums, sākums, beigas, priekšteči MS Project pierakstā "249FS+12 ned", resursi,
  % izpildīts), tastatūras navigācija, nosaukuma rediģēšana ar dubultklikšķi/Enter,
  failu ievilkšana, `.ovoproj` atvēršana bez tilta, saglabāšana `.ovoproj`.
- `apps/desktop`: Tauri 2 apvalks, kas palaiž tiltu kā `java -jar filebridge.jar stdio` un
  uztur procesu dzīvu; komandas failu lasīšanai/rakstīšanai ar `.bak`; failu asociācijas.
- README ar uzstādīšanas un palaišanas soļiem.

Pārbaudīts:
- `pnpm typecheck`, `pnpm lint`, `pnpm test` (core 12, shared 6, web 4 testi) — zaļi.
- Pārlūkā (Vite + tilts HTTP režīmā): parauga atvēršana, sakļaušana, pārdēvēšana, undo/redo,
  valodas maiņa uz LV, End/bultiņu navigācija 516 rindās.

Nav pārbaudīts / ierobežojumi:
- **Tauri apvalks nav kompilēts** — uz šī Mac nav Rust. Kods uzrakstīts pēc OvoTask parauga,
  bet pirmā kompilācija notiks, kad būs Rust (lokāli vai GitHub Actions).
- Java un Maven uz šī Mac nav instalēti sistēmā; izmantoti lejupielādēti JDK 21 un Maven 3.9
  no sesijas pagaidu mapes (README: `OVOPROJECT_JAVA_HOME`, `OVOPROJECT_MAVEN`).
- Saglabāšana tikai `.ovoproj` (MSPDI/.mpp — 3. fāze). Jauns projekts vēl bez uzdevumu
  pievienošanas (2. fāze). Timephased dati netiek lasīti (4. fāze).

## 2. fāze — uzdevumu tabula, Gants, hierarhija, saites, plānošanas dzinējs (2026-11-25)

Rezultāts: pilnībā rediģējams plāns ar Ganta diagrammu; datumi pēc katras izmaiņas tiek
pārrēķināti un parauga failam sakrīt ar Microsoft Project saglabātajiem.

Izdarīts:
- **Plānošanas dzinējs** (`packages/core/src/scheduler`): kalendāra aritmētika (darba laiks,
  izņēmumi, atkārtojošies izņēmumi, darba nedēļas, bāzes kalendāri), forward/backward pass,
  saites FS/SS/FF/SF ar lag/lead (arī kalendārajā laikā un procentos), ierobežojumi (ASAP,
  ALAP, SNET, SNLT, FNET, FNLT, MSO, MFO), deadline, kopsavilkumu rollups un saites uz
  kopsavilkumiem, neaktīvi un manuāli uzdevumi, ciklu noteikšana, kopējā/brīvā rezerve,
  kritiskais ceļš. MS Project īpatnības, kas bija jāatkārto: SNET/FNET uzdevums bez priekštečiem
  sākas konstrukcijas datumā arī pirms projekta sākuma; FF/SF pēctecis beidzas tieši uz
  robežas (piem. pirmdien 08:00); atskaites punkts sēž priekšteča beigu laikā; neaktīvie
  uzdevumi paliek iesaldēti.
- **References tests**: 343/343 lapu uzdevumi un 88/88 kopsavilkumi sakrīt ar parauga
  failā saglabātajiem datumiem (pielaide 1 min). Atverot paraugu, neviens datums nemainās.
- **Rediģēšana ar pārrēķinu**: ilgums ("10d", "2 ned", "3 дня", "?" = aptuvens), sākums
  (→ SNET), beigas (→ FNET + ilguma maiņa, kā MS Project), % izpilde (+ faktiskie datumi),
  priekšteču teksts "12FS+2d;7SS", atskaites punkts, aktīvs/neaktīvs, ierobežojumi,
  deadline, kalendārs, režīms; ievietošana virs/zem, dzēšana ar apakškoku, pakārtošana un
  pacelšana (outdent paņem līdzi nākamos brāļus kā MS Project), pārvietošana, saites
  pievienošana/noņemšana ar ciklu pārbaudi; pēc struktūras maiņas WBS/ID pārnumurējas un
  nederīgās kopsavilkuma–bērna saites tiek dzēstas.
- **Tabula**: šūnu kursors, rediģēšana ar dubultklikšķi/Enter/F2/rakstot, Tab starp
  kolonnām, Shift/⌘ izvēle, Insert/Delete, ⌥⇧←/→, konteksta izvēlne.
- **Ganta diagramma** (Canvas): divu līmeņu laika skala ar 8 mērogiem (gadi/ceturkšņi līdz
  dienas/stundas), nedarba dienu ēnojums, šodienas/projekta līnijas, kopsavilkuma iekavas,
  joslas, atskaites punkti, progress, kritiskais ceļš sarkanā, saites ar MS Project
  maršrutēšanu; vilkšana (pārvietot, mainīt ilgumu, progresu, zīmēt saiti), saites dzēšana
  ar klikšķi, sinhronā ritināšana ar tabulu, splitteris, ⌘+ritenis zoom, "Ietilpināt".
- **Uzdevuma informācijas dialogs**: Vispārīgi / Priekšteči / Papildu / Piezīmes ar
  katra lauka undo.
- Veiktspēja: 5000 uzdevumu pilns pārrēķins ~60 ms; viens labojums ar pārrēķinu ~100–180 ms
  (Immer patch veidošana; incrementāls pārrēķins atlikts uz 5. fāzi); tabula un Gants
  virtualizēti, 63 rindas DOM neatkarīgi no plāna lieluma.

Pārbaudīts: `pnpm typecheck`, `pnpm lint`, `pnpm test` (core 40, shared 6, web 28 testi);
pārlūkā uz parauga un uz sintētiska 5000 uzdevumu plāna (`scripts/gen-large.ts`): vilkšana,
undo, zoom, ritināšana.

Nav pārbaudīts / ierobežojumi:
- Resursu kalendāri vēl neietekmē plānošanu (4. fāze); darbs/vienības trijstūris (fixed
  units/work) — 4. fāze.
- Splits (Stop/Resume) un izlīdzināšana (leveling) nav.
- Tauri apvalks joprojām nav kompilēts (nav Rust).

## 3. fāze — failu slānis (2026-11-25)

Rezultāts: plānu var saglabāt kā Project XML (MSPDI) ar MPXJ un kā `.ovoproj`; `.mpp`
rakstīšana ir adapteris aiz `ProjectFileWriter` saskarnes (Aspose, pēc licences).

Izdarīts:
- `packages/core/src/io`: `ProjectFileWriter` saskarne, `WriterRegistry`, formātu
  paplašinājumi, `.ovoproj` serializācija.
- `apps/web`: trīs rakstītāji (ovoproj, mspdi, mpp), "Saglabāt" (⌘S) pārraksta atvērto failu,
  ja formāts rakstāms, citādi "Saglabāt kā…" (⇧⌘S) ar formāta izvēli un pieejamības
  iemesliem (nav tilta / nav licences / nav adaptera); `.mpp` nepieejamības gadījumā tiek
  piedāvāts XML. Pārlūkā — lejupielāde, darbvirsmā — fails ar `.bak`.
- `apps/filebridge`: `Importer` (JSON → MPXJ `ProjectFile`), operācijas `capabilities`, `write`
  (atomiska rakstīšana + `.bak`), `export`; HTTP `POST /write`, `POST /export`, `GET
  /capabilities`; CLI `write`/`capabilities`; Aspose adaptera karkass `src/aspose` aiz Maven
  profila `aspose` (noklusējumā netiek būvēts; licence no `OVOPROJECT_ASPOSE_LICENSE` vai
  `~/.config/ovoproject/aspose.lic`).
- `apps/desktop`: vispārīga `bridge_request` komanda; Rust uz šī Mac tagad ir (rustup),
  apvalks kompilējas.
- `scripts/roundtrip.mjs`: fails → JSON → XML → JSON ar lauku salīdzinājumu.

Pārbaudīts:
- Round-trip `node scripts/roundtrip.mjs samples/ProjectGrindu2026_10_ver1.mpp`: 517 uzdevumi,
  383 saites, 13 resursi, 107 piešķīrumi, 16 kalendāri; visi salīdzinātie lauki vienādi
  (vienīgā atšķirība — MPXJ "Unnamed Resource" atvasinātā kalendāra bāze, kas failam nav
  būtiska). JUnit: 26 testi (RoundTrip 7, Importer 8, WriteOp 4, SampleFile 7).
- Pārlūkā: Saglabāt kā → Project XML → lejupielāde; .mpp rāda "adapteris nav iebūvēts".
- Darbvirsmā: `OvoProject.app` (debug būve ar Rust) atver paraugu, ko padod Finder/`open -a`
  (failu asociācijas), pats palaiž `filebridge.jar stdio` no resursiem un rāda Gantu.
- MSPDI rakstītājs: `MSPDIWriter` ar MS Project saderīgu izvadi un `SaveVersion` 2016
  (`<SaveVersion>14`), timephased datus neraksta (MS Project tos pārģenerē).

Nav pārbaudīts / ierobežojumi:
- **Gala pārbaude Project Plan 365 ir tava**: XML no `Saglabāt kā → Project XML` jāatver bez
  kļūdām ar tiem pašiem datumiem. Pirmais fails pārbaudei: round-trip XML no parauga.
- Darbvirsmā saglabāšanas sistēmas dialogs netika vadīts automātiski (fona rīki to nespēj);
  rakstīšanas ceļš caur Rust `bridge_request` ir tas pats, kas pārbaudīts pa HTTP.
- `.mpp` rakstīšana: Aspose adaptera kods ir, bet netiek būvēts un nav pārbaudīts, kamēr nav
  licences (`mvn -Paspose package`, licence `OVOPROJECT_ASPOSE_LICENSE` vai
  `~/.config/ovoproject/aspose.lic`). Bez licences "Saglabāt kā MPP" piedāvā XML.
- XML nenes skatus/formatējumu un projekta `baselineDates` (formāta ierobežojums).
- Java runtime vēl nav iepakots lietotnē (`OVOPROJECT_JAVA_HOME`/`JAVA_HOME`/PATH); jlink
  runtime iepakošana — 7. fāzē.

## 4. fāze — kalendāri, resursi, piešķīrumi, izmaksas (2026-11-25)

Rezultāts: resursi ar likmēm un kalendāriem, piešķīrumi uzdevumiem, darbs un izmaksas, kas
sakrīt ar Microsoft Project vērtībām paraugā, pārslodzes indikācija, Resursu lapa un dialogi
darba laika un projekta informācijas rediģēšanai.

Izdarīts:
- **Dzinējs**: piešķīrumi tiek plānoti pēc resursa kalendāra (uzdevuma kalendārs, ja tāds ir,
  ņem virsroku); fixed duration uzdevumiem beigas nāk no uzdevuma kalendāra, fixed units/work
  — no pēdējā piešķīruma beigām. Darbs = ilgums × vienības (resursa kalendārā), izmaksas =
  darbs × likme (+ izmaksas par lietojumu), materiāliem daudzums × likme, izmaksu resursiem
  ievadītā summa; uzdevuma izmaksas + fiksētās izmaksas; rollups kopsavilkumos; faktiskās un
  atlikušās izmaksas pēc % izpildes. Pārslodze: pa dienām summētas vienības pret max units;
  atzīmē resursu un uzdevumus.
- **References tests**: 87/87 piešķīrumu un 83/83 uzdevumu darba vērtības sakrīt ar paraugu;
  datumi joprojām 100 %.
- **Rediģēšana**: resursi (pievienot ar personīgo kalendāru, mainīt laukus un likmes, dzēst
  ar piešķīrumiem), piešķīrumi (piešķirt/noņemt/vienības/darbs/izmaksas) ar MS Project
  trijstūri (fixed units/duration/work, effort driven), "Resursu nosaukumi" teksts
  "Anna[50%]; Betons[20]" ar jaunu resursu izveidi, kalendāri (jauns/pārdēvēt/dzēst, nedēļas
  dienas, izņēmumi ar atkārtošanos), projekta kalendārs, resursa kalendārs, projekta
  informācija (sākums, statusa datums, valūta, stundas dienā/nedēļā, noklusējumi).
- **UI**: skatu pārslēgs Gants / Resursu lapa; Resursu lapa ar rediģējamām kolonnām (tips,
  likmes ar vienību "60/d", max vienības, uzkrāšana, bāzes kalendārs) un darbu/izmaksām;
  uzdevumu tabulā rediģējama resursu kolonna, Darbs un Izmaksas kolonnas, pārslodzes ikona;
  dialogi "Mainīt darba laiku" (kalendāri, mēneša skats, darba nedēļa, izņēmumi), "Projekta
  informācija" un Resursu cilne uzdevuma informācijā.

Pārbaudīts: `pnpm typecheck`, `pnpm lint`, `pnpm test` (core 47, shared 6, web 38 testi);
pārlūkā uz parauga — Resursu lapa (13 resursi, pārslodzes ikonas), resursu kolonna
("Arnis Veinbergs[50%]; Sorin; Betons[20]" → jauns resurss, darbs 137,77 st), dialogi
"Projekta informācija" un "Mainīt darba laiku" atveras ar parauga datiem.

Nav pārbaudīts / ierobežojumi:
- Izņēmumu un darba nedēļu rediģēšana dialogā pārbaudīta tikai ar automātiskajiem testiem,
  ne ar roku pārlūkā; dialogi darbvirsmas lietotnē nav pārbaudīti (web būve ir tā pati).
- Timephased dati (darba sadalījums pa dienām, kontūras) netiek rēķināti; Task Usage un
  Resource Usage skati — 5. fāze.
- Izlīdzināšana (leveling) nav; pārslodze tikai tiek rādīta.
- Pārslodzes kritērijs: vienību summa dienā > max units; MS Project atzīmē arī minūšu
  pārklāšanos, tāpēc paraugā mēs rādām 2 pārslogotus resursus, Project — 9.

## 5. fāze — kritiskais ceļš, bāzes plāns, skati, filtri un grupēšana (2026-11-25)

Rezultāts: visi MS Project pamatskati, bāzes plāna saglabāšana un salīdzināšana, filtri,
grupēšana, kārtošana, pielāgojamas kolonnas un pielāgotie lauki.

Izdarīts:
- **Kodols**: skatu iestatījumi failā (`doc.views`: kolonnas, filtrs, kārtošana, grupēšana,
  mērogs, bāzes plāna izvēle — saglabājas `.ovoproj`), bāzes plāns 0–10 (saglabāt visam
  projektam vai izvēlētajiem, dzēst) ar novirzēm (sākums, beigas, ilgums, darbs, izmaksas),
  lauku reģistrs ar visiem iebūvētajiem un pielāgotajiem laukiem (Text1–30, Number1–20,
  Date1–10, Flag1–20, Cost1–10, Duration1–10, Start/Finish1–10, OutlineCode1–10) ar aliasiem,
  rindu modelis `buildDisplayRows` (filtri ar iepriekšdefinētiem variantiem un pielāgotiem
  nosacījumiem, kārtošana struktūrā vai plakani, grupēšana ar intervāliem un rollups),
  timephased darba sadalījums pa dienām un grupām (nedēļas, mēneši) Usage skatiem.
- **Tabula**: kolonnas no iestatījumiem, pielāgoto lauku rediģēšana, kolonnas ievietošana
  (meklēšana), slēpšana, platuma vilkšana, lauka pārdēvēšana (alias saglabājas arī XML),
  grupu rindas ar sakļaušanu un rollups.
- **Skatu josla**: skata izvēle (Gants, Izsekošanas Gants, Uzdevumu lapa, Uzdevumu noslodze,
  Resursu lapa, Resursu noslodze, Tīkla diagramma, Kalendārs, Laika josla), filtri (Visi,
  Aktīvie, Kritiskie, Atskaites punkti, Kopsavilkumi, Nepabeigtie, Pabeigtie, Procesā,
  Nokavētie, Datumu intervāls, Ar resursu, Pielāgots ar nosacījumiem UN/VAI), grupēšana
  (ātrie lauki + dialogs ar intervālu), kārtošana (3 atslēgas, struktūras saglabāšana), bāzes
  plāna izvēlne (saglabāt/dzēst, kuru rādīt), slēdži Kritiskie / Bāzes plāns.
- **Izsekošanas Gants**: bāzes joslas zem uzdevumiem, % izpildes uzraksti, kolonnas ar
  bāzes datumiem un novirzēm.
- **Skati**: Uzdevumu noslodze un Resursu noslodze (dalīts režģis ar timephased darbu pa
  nedēļām/mēnešiem/dienām tajā pašā mērogā kā Gants, pārslodzes šūnas sarkanas, kopsummas),
  Tīkla diagramma (Canvas, kolonnas pēc garākā priekšteču ceļa, kritiskie sarkani, pabeigtie
  ar X, panoramēšana un zoom 25–200 %, virtualizēta zīmēšana), Kalendārs (mēneša režģis ar
  uzdevumu joslām joslu rindās, "+N vēl", brīvdienu ēnojums), Laika josla (projekta josla,
  piespraustie uzdevumi vai 1. līmeņa kopsavilkumi un atskaites punkti, šodienas līnija;
  konteksta izvēlnē "Pievienot laika joslai").

Pārbaudīts: `pnpm typecheck`, `pnpm lint`, `pnpm test` (core 54, shared 6, web 54 testi);
pārlūkā uz parauga: filtrs "Kritiskie" (42 rindas ar saistītajiem kopsavilkumiem), grupēšana
pēc % izpildes ar rollup joslām Gantā, Izsekošanas Gants ar bāzes joslām, Uzdevumu un Resursu
noslodze, Tīkla diagramma, Kalendārs, Laika josla.

Nav pārbaudīts / ierobežojumi:
- Noslodzes skati un Kalendārs/Tīkls/Laika josla nelieto tabulas filtru un grupēšanu (rāda
  visus uzdevumus); filtri darbojas Ganta, Izsekošanas Ganta un Uzdevumu lapas skatos.
- Timephased darbs ir plakans (Flat kontūra); sadalījuma rediģēšana šūnās nav.
- Noslodzes režģis sākumā rāda plāna agrāko datumu (nav automātiskās ritināšanas uz projekta
  sākumu kā Gantā).
- Rezerves (slack) joslas Gantā netiek zīmētas; kritiskais ceļš redzams ar sarkanām joslām un
  filtru "Kritiskie".
- Pielāgoto lauku uzmeklēšanas tabulas (lookup) un grafiskie indikatori nav; alias ir.
- Skatu iestatījumi saglabājas tikai `.ovoproj` failā (XML tos nenes).

### Labojumi pēc 5. fāzes (2026-11-25)

Pēc īpašnieka piezīmēm (1, 2, 3, 5 un tabulas/joslu formatēšana kā Project Plan 365):
- **Filtri, kārtošana un grupēšana visos skatos**: Uzdevumu noslodze (arī grupu rindas ar
  summām), Resursu noslodze (piešķīrumi tikai filtrētajiem uzdevumiem), Tīkla diagramma,
  Kalendārs un Laika josla seko Ganta tabulas iestatījumiem.
- **Noslodzes režģis** sākas no projekta sākuma (kā Gants).
- **Rezerves joslas** Gantā (slēdzis "Rezerve": tieva līnija no beigām līdz vēlākajām beigām).
- **Pielāgotie lauki**: uzmeklēšanas tabulas (vērtība + apraksts, "tikai no tabulas" → šūnā
  izvēlne) un grafiskie indikatori (noteikumi ar ikonu un krāsu, pirmais atbilstošais uzvar,
  ikona vērtības vietā vai blakus). Saglabājas failā (arī Project XML nes lookup tabulas).
- **Formatēšana** (izvēlne "Formāts" un konteksta izvēlne):
  - "Fonts un krāsa…" — rindas fons, teksta krāsa, treknraksts/slīpraksts/pasvītrojums/
    pārsvītrojums izvēlētajām rindām (kā PP365 "Font"); glabājas `.ovoproj` (XML nenes).
  - "Formatēt joslu…" — izvēlētā uzdevuma josla: sākuma/vidus/beigu forma (bulta, rombs,
    aplis, kvadrāts, trijstūris, līnija; pilna/kontūra), raksts (pilns/svītrots/nav),
    augstums, krāsa, joslas teksts pa kreisi/pa labi/augšā/apakšā/iekšā; glabā tikai
    atšķirības no kategorijas stila.
  - "Joslu stili…" — tas pats katrai kategorijai (uzdevums, kritiskais, kopsavilkums,
    atskaites punkts, manuāls, neaktīvs, izpilde, bāzes plāns, rezerve, galatermiņš, grupa).
  Gants zīmē pēc šiem stiliem (ieskaitot marķierus un tekstus); viss saglabājas `.ovoproj`.

Pārbaudīts pārlūkā: rezerves joslas, "Formatēt joslu" (sarkana josla), filtrs noslodzes skatā,
Fonts/Joslu stili dialogi atveras; testi 54/6/56 zaļi.
Ierobežojumi: joslu stili un rindu formāti netiek rakstīti XML/.mpp (MPXJ tos neatbalsta);
lookup tabulas XML nes, grafiskos indikatorus — nē.

## 6. fāze — OvoTask imports/eksports (2026-11-25)

Jauna pakotne `packages/ovotask` un rīkjoslas izvēlne **OvoTask** tīmekļa/darbvirsmas lietotnē.

### Kas uzbūvēts
- **REST klients** (`client.ts`) OvoTask publiskajam API `/api/v1`: Bearer pilnvara (personīgā
  `ovk_…` vai JWT), kursoru lapošana, RFC 7807 kļūdas, `If-Match` versijas, 429 atkārtojumi.
  Projekta uzdevumi tiek ielasīti kopā ar apakšuzdevumiem (`/subtasks`), atkarībām un aprakstiem.
- **Lauku kartējums** (`mapping.ts`): nosaukums ↔ `title`, piezīmes ↔ `description` (Tiptap
  rindkopas ↔ vienkāršs teksts), sākums ↔ `startAt`, beigas ↔ `dueAt` (datumi bez laika),
  atskaites punkts ↔ `kind: milestone`, % pabeigts ↔ `completed` + OvoTask pielāgotais skaitļa
  lauks **“Percent complete”**, resursi ↔ atbildīgais un līdzstrādnieki (pēc e‑pasta, tad pēc
  vārda), hierarhija ↔ `parentTaskId`, saites FS ar nobīdi dienās ↔ `dependencies` (`lagDays`).
  SS/FF/SF saites OvoTask nav — tās netiek eksportētas un priekšskatījumā ir brīdinājums.
- **Saite starp ierakstiem**: OvoTask uzdevuma ID glabājas **Text30 “OvoTaskID”** (paraugā
  brīvs); OvoTask pusē uzdevumam tiek rakstīts pielāgotais teksta lauks **“OvoProject GUID”**
  (uzdevumiem bez GUID tas tiek ģenerēts). Atkārtots imports/eksports **atjaunina, nevis dublē**.
- **Priekšskatījums** (`diff.ts`): katram uzdevumam statuss *jauns / mainīts / dzēsts /
  nemainīts*, atšķirīgie lauki (vecā → jaunā vērtība) un **uzvarētāja puse** (Plāns / OvoTask /
  Izlaist) — pa vienam vai visiem uzreiz. Datumus salīdzina pa darba dienām (OvoTask datums
  sestdienā = plāna piektdiena), tukšs OvoTask datums netiek uzskatīts par izmaiņu, kopsavilkuma
  rindām datumus/procentus (plānā aprēķinātus) nesalīdzina.
- **Sinhronizācija** (`sync.ts`): puse “Plāns” rada/atjaunina/dzēš OvoTask uzdevumus, puse
  “OvoTask” rada/atjaunina/dzēš plāna uzdevumus; pēc tam saskaņo FS saites starp sasaistītajiem
  uzdevumiem. Izmaiņas plānā ir viens atsaukšanas solis (“OvoTask sinhronizācija”).
- **UI**: “Pieslēgties OvoTask…” (servera adrese, API pilnvara, pārbaude, organizācija; glabājas
  tikai šajā datorā), “Importēt no OvoTask…” (jaunā plānā / plāna beigās / zem izvēlētā
  uzdevuma), “Eksportēt uz OvoTask…” un “Eksportēt atlasītos…” (esošā vai jaunā OvoTask
  projektā), progresa josla un rezultāta kopsavilkums.
- **Rezerves ceļš bez API**: CSV OvoTask importa vedņa formātā (`external_id, title, description,
  start_at, due_at, assignee_email, parent_external_id, blocked_by, completed, kind, section`)
  — eksports (viss vai atlase) un imports (hierarhija, saites, atbildīgie pēc e‑pasta).
- Valodas: LV, EN, RU, UK, RO, NL (`ovotask` nosaukumtelpa, paritātes tests).

### Pārbaudīts
- 10 vienībtesti ar iebūvētu viltotu OvoTask serveri: eksports (izveide, atjaunināšana,
  dzēšana, hierarhija, saites, ID atpakaļraksts), imports (datumi, piezīmes, procenti,
  atbildīgie, hierarhija, saites, GUID atpakaļraksts), konflikti ar pušu izvēli, lapošana, CSV.
- **Lokālais OvoTask dev serveris** (`~/Projects/ovotask`, http://localhost:4000, demo
  organizācija) — produkcija netika aiztikta, OvoTask repozitorijs nav mainīts:
  - imports “Mājaslapas pārbūve” (23 uzdevumi, 3 līmeņi, atbildīgie, atskaites punkti) jaunā
    plānā; atkārtots priekšskatījums: 0 jauni / 0 mainīti / 23 nemainīti;
  - pārdēvēts uzdevums → eksports rāda 1 mainītu, pēc “Lietot” OvoTask nosaukums mainīts
    (versija pieaugusi), GUID un laukus izveidojis pats;
  - 3 atlasīti uzdevumi → jauns OvoTask projekts “OvoProject tests” (komanda, nosaukums) —
    datumi, atbildīgie, lauki pareizi;
  - CSV eksports (23 uzdevumi) un CSV ↔ plāns aplis testos.
- Pēc izvēles dzīvais tests: `OVOTASK_LIVE=http://localhost:4000 pnpm --filter @ovoproject/ovotask test`
  (importē projektu tukšā plānā un sagaida, ka otrs priekšskatījums ir bez atšķirībām).

### Ierobežojumi un priekšlikumi OvoTask API
- OvoTask uzdevumam nav sākuma/beigu **laika** un ilguma — plāns ilgumu rēķina no datumiem pēc
  kalendāra; tukšs datums OvoTask pusē plānā nedzēš datumu.
- OvoTask atbalsta tikai **beigas–sākums** saites ar nobīdi dienās; SS/FF/SF paliek tikai plānā.
- % pabeigts OvoTask ir tikai “pabeigts/nav” — starpvērtības glabā pielāgotais lauks.
- Priekšlikumi OvoTask API (nav obligāti, viss strādā arī bez tiem): `externalId` lauks
  uzdevumam (tagad — pielāgotais lauks “OvoProject GUID”), `percentComplete` lauks, SS/FF/SF
  atkarību tipi, `startAt`/`dueAt` ar laiku, masveida `POST /tasks/bulk` ātrākam eksportam.
- Darbvirsmas lietotnē CSP `connect-src` paplašināts uz `https:`/`http:`; OvoTask serverim jāatļauj
  izcelsme `tauri://localhost` / `http://tauri.localhost` (OvoTask noklusējumā to dara).
- Pilnvara glabājas pārlūka/WebView `localStorage` (tikai šajā datorā); atslēgu ķēde — 7. fāzē, ja vajadzīgs.

## 7. fāze — druka/PDF, Excel/CSV, kopēt/ielīmēt, meklēšana, instalatori (2026-11-25)

### Kas uzbūvēts
- **Druka un PDF** (izvēlne **Izvade → Drukāt…**, ⌘P/Ctrl+P): drukas iestatījumi — virsraksts,
  saturs (tabula + Gants / tikai tabula / tikai Gants), papīrs (A4, A3, Letter, Legal),
  orientācija, ietilpināšana lapas platumā, laika skala (viss projekts vai no–līdz). Izkārtojums
  pa lapām (`components/output/PrintView.tsx`): katrā lapā galvene ar virsrakstu, datumu un
  “lapa N no M”, kreisajā pusē redzamās tabulas kolonnas ar atkāpēm, treknrakstu kopsavilkumiem un
  rindu formātiem, labajā — **Ganta attēls no tā paša renderētāja, kas ekrānā** (kanva tiek
  nofotografēta ārpus ekrāna katrai lapai, tāpēc joslu stili, marķieri, teksti, kritiskais ceļš,
  bāzes plāns un rezerve izskatās identiski). PDF — sistēmas drukas dialogā “Saglabāt kā PDF”
  (pārlūkā un darbvirsmas lietotnē; Tauri izmanto `plugin:webview|print`).
- **Excel eksports** (`lib/xlsx.ts` — mazs pašrakstīts `.xlsx` rakstītājs uz `fflate`, bez lielām
  bibliotēkām): pašreizējās tabulas redzamās kolonnas un rindas ar filtru/kārtojumu/grupējumu,
  tipizētas šūnas (datumi, procenti, valūta ar projekta simbolu, skaitļi, jā/nē), virsraksta rinda
  iesaldēta, kontūras līmeņi pēc hierarhijas, pēc izvēles otra lapa “Resursi”.
- **CSV eksports** ar atdalītāja izvēli (komats, semikols, tabulācija; UTF‑8 ar BOM).
- **Kopēt/ielīmēt ar Excel**: ⌘C/Ctrl+C kopē atlasītās rindas kā tabulāciju atdalītu tekstu tieši
  tā, kā redzams tabulā; ⌘V/Ctrl+V ielīmē no atlasītās šūnas uz leju un pa labi caur tiem pašiem
  šūnu redaktoriem (nosaukums, ilgums, datumi, %, priekšteči, resursi, pielāgotie lauki); rindas
  aiz tabulas beigām tiek pievienotas; viss kā viens atsaukšanas solis (`DocumentSession.batch`).
- **Meklēšana** (⌘F/Ctrl+F, Izvade → Meklēt…): josla virs tabulas, meklē redzamo rindu šūnu
  tekstos (visās vai vienā kolonnā), Enter/Shift+Enter staigā pa atbilstībām, atlasa un
  ieritina rindu.
- **Iebūvēts Java runtime**: `scripts/jlink.mjs` ar `jlink` no JDK 21 izveido ~63 MB runtime
  (`apps/desktop/src-tauri/runtime`, gitignore), kas tiek iepakots lietotnē kā resurss; tilts to
  izmanto pirms jebkuras sistēmas Java. Pārbaudīts: `OvoProject.app` palaista bez
  `JAVA_HOME`/`OVOPROJECT_JAVA_HOME` atver parauga `.mpp` ar `Resources/runtime/bin/java`.
- **GitHub Actions**: `ci.yml` (typecheck, lint, testi, Maven testi tiltam) un `desktop.yml`
  (macOS Apple silicon + Intel, Windows x64: Maven → jlink → web build → `tauri-action`; `.dmg`,
  NSIS `.exe` un `.msi` kā artefakti; tagam `v*` — melnraksta GitHub Release). Parakstīšana un
  notarizācija ieslēdzas tikai ar noslēpumiem `APPLE_*` (Developer ID + App Store Connect
  atslēga) un `AZURE_*` (Trusted Signing) — bez tiem macOS būvējums ir ad‑hoc parakstīts.
- Versija `1.0.0` `tauri.conf.json`.

### Pārbaudīts
- Testi: core 56, shared 6 (paritāte 6 valodām ar jauno `output` nosaukumtelpu), ovotask 10,
  web 56 (jauni `xlsx.test.ts`); typecheck un lint tīri.
- Pārlūkā uz parauga (507 uzdevumi): meklēšana, kopēšana (TSV ar visām kolonnām), ielīmēšana
  (vērtības, ko nevar ielīmēt — paziņojums), drukas dialogs un izkārtojums (24 lapas A4 ainavā,
  Ganta attēli katrai lapai), Excel/CSV dialogi.
- Darbvirsmas lietotne (`tauri build --debug`): palaižas ar iebūvēto runtime, atver `.mpp`.

### Ierobežojumi
- PDF tiek radīts caur sistēmas drukas dialogu (nav sava PDF ģeneratora) — tāpat kā PP365.
- Drukas iestatījumi netiek saglabāti failā. Noslodzes, Tīkla, Kalendāra un Laika joslas skati
  pievienoti drukai 2026-12-02 (skat. zemāk).
- `desktop.yml` vēl nav darbināts GitHub Actions vidē (pirmais palaidiens — ar tagu `v1.0.0` vai
  manuāli); Windows būvējums šajā Mac nav pārbaudāms.

### Project Plan 365 pārbaude (2026-11-25, pēc 7. fāzes)

Īpašnieks PP365 Mac versijā saņēma `Error Importing from XML: Format_InvalidStringWithValue,
5704674816.00`. Izmeklēts ar PP365 pašā datorā (XML varianti bez atsevišķiem elementiem):
- fails **bez izmaksu elementiem** atveras (uzdevumi, datumi, saites, resursi, Gants);
- fails ar vienu vienīgu `<FixedCost>0</FixedCost>` krīt ar `0.00` — tātad PP365 Mac noraida
  **jebkuru** izmaksu vērtību, ja macOS reģions lieto decimālo komatu (šeit `en_US@rg=lv`):
  tas formatē skaitli ar punktu un parsē atpakaļ ar reģiona formātu. Tā ir PP365 kļūda; arī
  MS Project paša XML šādā vidē krīt tāpat.
Risinājums: “Saglabāt kā → Project XML” rūtiņa **“Bez izmaksām (Project Plan 365 Mac)”**
(`document.export.omitCosts` tiltam — neraksta izmaksas, likmes, bāzes plāna izmaksas), kā arī
izmaksas tagad vienmēr noapaļotas līdz centiem, kopsavilkumu aprēķinātās izmaksas netiek
rakstītas un vērtības virs 21 474 836,47 tiek izlaistas (32 bitu lasītāji). Alternatīva lietotājam:
macOS reģiona skaitļu formāts ar decimālpunktu.

### Pirmais instalatoru būvējums GitHub Actions (2026-12-02)

Pēc GitHub minūšu limita atjaunošanas darbplūsmas palaistas atkārtoti ("Re-run jobs"):
- **CI** — zaļš (1 min 25 s): typecheck, lint, testi, Maven testi tiltam.
- **Desktop** (tags `v1.0.0`, commit `7537188`) — zaļš, 18 min 16 s, trīs artefakti: macOS Apple
  silicon (75 MB), macOS Intel (77 MB), Windows x64 (147 MB, NSIS `.exe` un `.msi`). macOS
  būvējumi ad-hoc parakstīti (bez Developer ID un notarizācijas — nav noslēpumu), Windows
  neparakstīts. Melnraksta GitHub Release "OvoProject v1.0.0" ar 8 pielikumiem izveidots
  automātiski; publicēšana — īpašnieka lēmums.
- `actions/setup-java` pacelts uz v5 (v4 novecojis).

### Release v1.0.0 publicēts (2026-12-02)

Pēc īpašnieka apstiprinājuma ("Publicēt Release") melnraksts publicēts kā **OvoProject 1.0.0**
(`Latest`): https://github.com/arnisveinbergs-bit/ovoproject/releases/tag/v1.0.0. Piezīmēs
angļu valodā: iespēju kopsavilkums, lejupielādes pa platformām, zināmie ierobežojumi
(nenotarizēts macOS / neparakstīts Windows, nav `.mpp` rakstīšanas, PP365 decimālkomata
problēma). Mācība: uz viena taga var pastāvēt divi Release ieraksti — `releases/edit/v1.0.0`
atvēra vecu tukšu melnrakstu no 2026-11-25, nevis GitHub Actions melnrakstu ar pielikumiem;
tukšais ieraksts izdzēsts, publicēts pareizais ar visiem 8 pielikumiem.

## Druka: noslodzes un tīkla skati (2026-12-02)

Pēc v1.0.0 publicēšanas īpašnieks izvēlējās nākamo darbu: "drukā iekļaut noslodzes un tīkla
skatus".

### Kas uzbūvēts
- `PrintView` kļuvis par sadalītāju pēc aktīvā skata (`printKindOf`): Ganta skati (arī lapas,
  kalendārs, laika josla) → `GanttPrint` (līdzšinējais izkārtojums), Uzdevumu/Resursu noslodze →
  `UsagePrint`, Tīkla diagramma → `NetworkPrint`. Kopīgs lapas rāmis `PrintPage` (virsraksts,
  datums, "lapa X no Y", mērogs).
- **Noslodzes druka** (`UsagePrint.tsx`): tīrs HTML (bez canvas) — kreisajā pusē tabula
  Nosaukums / Darbs / Vienības / Izmaksas tādā pašā kolonnu dalījumā kā ekrānā, labajā — laika
  skalas šūnas ar darbu periodā; pārslodzes šūnas resursu noslodzē iekrāsotas sarkanas; piešķīrumu
  rindas kursīvā. Laika skala tiek dalīta joslās pa šūnu robežām (`splitStrips`), lapas kārtībā
  "uz leju, tad pa labi". "Ietilpināt lapas platumā" izvēlas smalkāko tālummaiņu, kuras šūnu
  rinda ietilpst pirmajā joslā; ja neietilpst pat ceturkšņi, tie tiek sašaurināti no 137 px līdz
  72 px (vērtības "1 080 h" joprojām ietilpst). Visas rindas tiek drukātas izvērstas (ekrāna
  sakļaušanas stāvoklis paliek komponentē).
- Rindu veidošana un šūnu vērtības izdalītas tīrās funkcijās `views/usage/rows.ts`, ko lieto gan
  ekrāna skati, gan druka; `buildUsageLayout` eksportēts no `UsageGrid`.
- **Tīkla druka** (`NetworkPrint.tsx`): zīmēšana no `NetworkDiagram` izdalīta funkcijā
  `paintNetwork(ctx, layout, …, viewRect)`, ko lieto gan ekrāns, gan druka. Lapas = veselu kolonnu
  × rindu flīzes (`networkTiles`), griezums spraugu vidū, saites, kas iziet no lapas, turpinās
  nākamajā. Katra flīze tiek uzzīmēta 2× izšķirtspējā gaišajā paletē (`LIGHT_PALETTE`) neatkarīgi
  no ekrāna tēmas. "Ietilpināt" samazina kastītes līdz 60 %, tālāk — vairāk lapu.
- Drukas dialogs pielāgojas skatam: noslodzei "Tabula un detaļas / Tikai tabula / Tikai detaļas",
  tīklam nav satura un laika skalas opciju; katram savs paskaidrojums (6 valodās).
- Ganta drukas uzlabojums: vienlaikus tiek montēti ne vairāk kā 8 momentuzņēmumi (agrāk — visi
  uzreiz, un 70 lapu plānam kadri kļuva tik smagi, ka sagatavošana ilga minūtes; tagad ~19 s
  Chrome).

### Pārbaudīts
- Testi: `print-layouts.test.ts` (skatu kartējums, laika spans, joslu dalīšana, tīkla flīzes,
  noslodzes rindas un vērtības); visi 63 web testi un lokāļu paritāte zaļi; tsc un eslint tīri.
- Pārlūkā ar paraugu (507 uzdevumi): Uzdevumu noslodze, Resursu noslodze (24 lapas, 4 joslas)
  un Tīkla diagramma (21 lapa pie 0,6 mēroga) izkārtojas pareizi; Ganta druka joprojām strādā.
  Piezīme: iebūvētajā Claude pārlūka panelī, kad tas ir paslēpts, animācijas kadri ir ierobežoti
  līdz ~2/s, un Ganta momentuzņēmumi tur nepabeidzas — tā ir paneļa īpatnība, Chrome un
  darbvirsmas lietotnē tā nav.

### Ierobežojumi
- Noslodzes druka vienmēr izvērsta; sakļautie uzdevumi/resursi netiek ņemti vērā.

## Druka: kalendāra un laika joslas skati (2026-12-02)

Turpinājums pēc īpašnieka norādes "pabeidz — kalendāra un laika joslas skati drukā joprojām".

### Kas uzbūvēts
- **Kalendāra druka** (`CalendarPrint.tsx`): viena lapa katram projekta (vai izvēlētā "No/līdz"
  perioda) mēnesim — tas pats 6 × 7 režģis, joslu pakošana un "+N vēl" kā ekrānā. Tīrais
  izkārtojums (`taskDays`, `packWeek`, `monthsBetween`) izdalīts failā `views/calendar/layout.ts`,
  ko lieto gan ekrāns, gan druka. Rindu augstums un joslu skaits tiek rēķināts no lapas augstuma.
  Drukas dialogs kalendāram rāda lapu skaitu ("131 lapas, pa vienai katram mēnesim" visam
  paraugam, jo tajā ir uzdevums ar 2018. gada ierobežojumu — ar "No/līdz" var izvēlēties periodu).
- **Laika joslas druka** (`TimelinePrint.tsx`): `TimelineView` ieguvis `width` (fiksēts platums,
  bez mērīšanas) un `static` (bez peles kartītes, fokusa un "×" pogas) parametrus; druka to
  montē lapas platumā vienā lapā, un, ja joslu rindas neietilpst lapas augstumā, lapu samazina.
  Rādāmo uzdevumu izvēle (piespraustie vai 1. līmenis + atskaites punkti) izdalīta funkcijā
  `timelineTasksOf`, ko lieto arī ekrāns.
- Drukātajās lapās krāsu mainīgie vienmēr ir gaišās tēmas (`#print-root { --accent … }`), tāpēc
  arī tumšajā režīmā SVG laika josla un kalendārs drukājas gaiši.
- Dialoga opcijas pēc skata: kalendāram ir laika periods, bet nav satura un "ietilpināt";
  laika joslai ir tikai papīrs un orientācija.

### Pārbaudīts
- Testi: `monthsBetween`, `timelineTasksOf`, skatu kartējums; 65 web testi, lokāļu paritāte,
  tsc un eslint zaļi.
- Chrome ar paraugu: kalendārs 2025. gada septembrim–oktobrim (2 lapas), laika josla (1 lapa,
  "Šodien" līnija, atskaites punkti, kritiskais kopsavilkums sarkans).

### Ierobežojumi
- Laika joslas mēnešu nosaukumi netiek rādīti, ja mēneši ir pārāk šauri (tāpat kā ekrānā);
  12 gadu projektam skalā paliek tikai atzīmes.
- Kalendāra druka nerāda ekrānā atvērto mēnesi īpaši — vienmēr visu periodu.

## Versija 1.1.0 (2026-12-02)

Pēc drukas papildinājumiem īpašnieks apstiprināja jaunu versiju ("Jā, 1.1.0"): `tauri.conf.json`
versija 1.1.0, tags `v1.1.0`, GitHub Actions būvē instalatorus un izveido melnraksta Release.
Izmaiņas kopš 1.0.0: druka visiem skatiem (uzdevumu/resursu noslodze, tīkla diagramma,
kalendārs, laika josla), ātrāka Ganta drukas sagatavošana, `setup-java` v5.

Desktop #3 zaļš 12 min 36 s (Rust un Maven keši); pēc īpašnieka "Publicēt 1.1.0" Release
publicēts kā **OvoProject 1.1.0** (`Latest`, 8 pielikumi):
https://github.com/arnisveinbergs-bit/ovoproject/releases/tag/v1.1.0. Piezīme: pēc "Save draft"
GitHub melnrakstam piešķir jaunu `untagged-…` adresi — rediģēšanas saite jāņem no Release saraksta.

## Priekšteču un resursu izvēlnes tabulas šūnās (2026-12-02)

Īpašnieks pēc 1.1.0 instalēšanas parādīja PP365 ekrānuzņēmumu ar nolaižamo atzīmju sarakstu
priekšteču šūnā un lūdza tādu pašu ērtību ("izvēlnes iespējas priekšteči, resursi").

### Kas uzbūvēts
- `components/tableui/CellPicker.tsx`: rediģējot šūnu "Priekšteči" vai "Resursu nosaukumi",
  zem šūnas atveras saraksts ar izvēles rūtiņām — visi uzdevumi (ar ID, atkāpi pēc struktūras
  līmeņa, kopsavilkumi treknrakstā; pats uzdevums nav sarakstā) vai visi resursi, augšā filtrs
  pēc ID vai nosaukuma. Atzīme pievieno FS saiti ar nulles nobīdi vai 100 % piešķīrumu, noņemšana
  dzēš; katra atzīme ir atsevišķs atsaucams labojums, un šūnas teksts tiek atjaunots, tāpēc
  rakstīšana ("12SS+2d", "Anna[50%]") darbojas kā līdz šim. Cikliska saite tiek noraidīta ar
  esošo paziņojumu.
- Saraksts atveras pie uzdevuma, ko rediģē (ritina līdz iepriekšējam uzdevumam), resursiem — pie
  pirmā atzīmētā. Peles klikšķi sarakstā nenoņem fokusu no šūnas; fokuss filtrā un atpakaļ
  neaizver rediģēšanu; klikšķis ārpusē apstiprina šūnu kā līdz šim.
- Atradums: `assignResource` atgriež jauno uid, tāpēc Immer `session.update` to jāiesaiņo
  producerā bez atgriežamās vērtības (citādi "returned a new value and modified its draft").

### Pārbaudīts
- Testi `TaskTable.test.tsx`: resursa piešķiršana/noņemšana ar atzīmi, priekšteča noņemšana un
  pievienošana caur filtru; 67 web testi, lokāļu paritāte, tsc un eslint zaļi.
- Chrome ar paraugu: priekšteču saraksts 507 uzdevumiem atveras uzreiz, atzīme ieraksta "6" šūnā
  un pārrēķina Gantu; resursu saraksts rāda piešķirto resursu atzīmētu.

### Ierobežojumi
- Saiti ar citu tipu vai nobīdi joprojām ievada ar tekstu vai dialogā "Priekšteči"; vienības,
  kas nav 100 %, — ar tekstu vai dialogā "Resursi".
- Tastatūras navigācijas sarakstā nav (bultiņas paliek šūnas ievadlaukā).

## Ganta uzvedne "kāpēc kritisks" (2026-12-02)

Īpašnieks jautāja, kas izsauc sarkano krāsu Gantā (kritiskais ceļš) un kur redzēt cēloni.
Uzvirzot peli uz joslas, uzvedne tagad zem sākuma/beigām/izpildes rāda: "Kritisks: kopējā
rezerve 0 d" vai "Kopējā rezerve: X · brīvā: Y", ierobežojumu ar datumu, termiņu un kritiskos
priekštečus (saites, kurām abi gali ir kritiski). Rindas veido tīrā funkcija
`app/gantt-tooltip.ts` (`ganttTooltipLines`, `criticalPredecessorIds`), `GanttRow.tooltip`
nes gatavus tekstus; 6 valodas (`common.json` → `gantt.tip.*`). Testi `gantt-tooltip.test.ts`;
pārbaudīts Chrome ar paraugu.

## Darbvirsmas izvēlņu josla (2026-12-02)

Īpašnieks: "Nav izvēlnes atvērt, saglabāt u.t.t., arī pārējās izvēlnes ir gandrīz tukšas" —
Tauri lietotnei nebija savas izvēlnes, macOS rādīja tikai noklusēto (File → Close Window).

### Kas uzbūvēts
- Rust komanda `set_app_menu(spec)` (`lib.rs`): web puse apraksta izvēlni JSON (apakšizvēlnes,
  vienumi ar id/nosaukumu/īsinājumtaustiņu, atdalītāji, sistēmas vienumi about/quit/hide/
  copy/paste/select_all/close_window/minimize/fullscreen…), Rust to uzbūvē ar `MenuBuilder` un
  `app.set_menu`; izvēlētā vienuma id tiek nosūtīts web pusei kā `menu` notikums.
- `apps/web/src/app/menu.ts`: `buildMenuSpec` (nosaukumi no esošajām i18n atslēgām, jaunas
  tikai `menu.*` sešās valodās) un `runMenuCommand` (tās pašas darbības, ko lieto rīkjosla).
  Izvēlnes: OvoProject (macOS), Fails, Rediģēt, Skats, Projekts (arī OvoTask dialogi), Logs.
  Bez projekta ar projektu saistītie vienumi ir neaktīvi; izvēlne tiek pārbūvēta, mainot valodu
  vai atverot/aizverot projektu.
- Īsinājumtaustiņi izvēlnē (⌘N/⌘O/⌘S/⇧⌘S/⌘P/⌘F/⌘Z/⇧⌘Z/⌘I/⌘=/⌘-/⌘0/F9) macOS tiek apstrādāti
  pirms WebView, tāpēc "Atsaukt" izvēlnē teksta laukā izsauc lauka paša atsaukšanu
  (`document.execCommand('undo')`), citur — dokumenta atsaukšanu.
- Tālummaiņa no izvēlnes iet caur `ui.zoomRequest`, uz ko reaģē `PlanView`.
- Atradums: `tauri-build` kopē resursus uz `target/debug`, un jlink runtime faili ir tikai
  lasāmi — atkārtota būve krīt ar "Permission denied", līdz `chmod -R u+w target/debug/runtime`.

### Ierobežojumi
- Izvēlnes atzīmes (kritiskie, bāzes plāns, rezerve) ir pārslēdzējas bez ķeksīša stāvokļa.
- Pārlūka versijā izvēlnes nav (tur ir rīkjosla un tastatūras īsinājumi).

## Versija 1.2.0 (2026-12-02)

Īpašnieka apstiprinājums "Jā, 1.2.0": `tauri.conf.json` 1.2.0, tags `v1.2.0`. Kopš 1.1.0:
priekšteču un resursu izvēles saraksti tabulas šūnās, Ganta uzvedne par kritiskumu/rezervi/
ierobežojumu, darbvirsmas izvēlņu josla, `jlink.mjs` atstāj runtime rakstāmu.

GitHub macOS arm64 runneri 2026-12-02 pēcpusdienā nebija pieejami (pieci mēģinājumi nokrita ar
"job was not acquired by Runner … capacity constraints"), tāpēc `desktop.yml` Apple silicon būve
pārcelta uz `macos-15-intel` ar krustbūvi: Rust mērķis `aarch64-apple-darwin`, Java runtime
jlinkots no arm64 Temurin JDK `jmods` (`OVOPROJECT_JLINK_MODULE_PATH`, `jlink.mjs`). Lokāli uz šī
Mac `.dmg` solis krīt ar macOS 27 `hdiutil` brīdinājumu — `.dmg` jātaisa ar
`hdiutil create -srcfolder` pašrocīgi.

Krustbūve izgāja (Desktop #5 uz taga `v1.2.0` pie `40141ac`): arm64 binārs, arm64 Temurin
21.0.13.1 runtime palaižas, tilts startē (pārbaudīts, lejupielādējot `.dmg` šajā Mac). Pēc īpašnieka
"Publicēt 1.2.0 un instalēt" Release **OvoProject 1.2.0** publicēts kā `Latest` ar 8 pielikumiem:
https://github.com/arnisveinbergs-bit/ovoproject/releases/tag/v1.2.0. Šajā Mac instalēta tieši CI
būve no publicētā `.dmg` (/Applications/OvoProject.app).


## Versija 1.2.1 — Windows: failu tilts nestartēja (2026-12-03)

Īpašnieka ziņojums: Windows datorā sākuma lapa rāda "The file bridge is not running" un
.mpp failus nevar atvērt (1.2.0). Cēlonis: Tauri `resource_dir()` ceļu veido no kanonizētā
izpildfaila ceļa, kas uz Windows ir `\\?\C:\Users\…\OvoProject`; Java palaidējs tādu
`-jar \\?\…\filebridge.jar` ceļu neatver, process tūlīt beidzas, un UI redz tikai "nav pieejams".

- `apps/desktop/src-tauri/src/bridge.rs`: `strip_verbatim` noņem `\\?\` (un `\\?\UNC\`)
  prefiksu resursu mapei (tikai uz Windows; vienības tests). Procesa beigu kods tiek pievienots
  `bridge_exited` kļūdai.
- Jauna komanda `bridge_status` → `{available, error}`; sākuma lapas paziņojums darbvirsmas
  lietotnē rāda īsto iemeslu ("Iemesls: …", `common:file.bridgeReason` sešās valodās), bet
  `pnpm dev:bridge` padomu tikai pārlūka režīmā. `ui.bridgeError` veikalā.
- CI (`desktop.yml`), Windows darbs: pēc būves instalē NSIS klusi (`/S`), pārbauda, ka
  `%LOCALAPPDATA%\OvoProject\runtime\bin\java.exe` un `filebridge.jar` ir vietā, un ka
  iepakotais tilts atbild uz `ping`; informatīvi parāda, ko palaidējs saka par `\\?\` ceļu.

Nav pārbaudīts uz īsta Windows datora (šajā darba vietā tāda nav): pārbaude ir CI dūmu tests
un vienības tests; galīgo apstiprinājumu dod īpašnieks ar 1.2.1 instalāciju.

Desktop #6 uz `v1.2.1`: dūmu tests apstiprināja cēloni (iepakotais tilts ar parasto ceļu atbild
`pong`; ar `\\?\` ceļu Java saka "Could not find or load main class"), bet solis nokrita, jo šīs
informatīvās pārbaudes izejas kods kļuva par soļa rezultātu. Labots (`$LASTEXITCODE = 0`); lai
nepārvietotu tagu, versija ir **1.2.2**, tags `v1.2.2`. Melnraksts `v1.2.1` (tikai macOS pielikumi)
paliek dzēšams.

Īpašnieka "Publicēt 1.2.2" (2026-12-03): Desktop #7 uz `v1.2.2` (`eac56ee`) zaļš visās platformās,
Windows dūmu tests 7 s; Release **OvoProject 1.2.2** publicēts kā `Latest` ar 8 pielikumiem:
https://github.com/arnisveinbergs-bit/ovoproject/releases/tag/v1.2.2. Liekais melnraksts un tags
`v1.2.1` dzēsti. Pārbaude uz īsta Windows datora paliek īpašniekam.

Īpašnieka apstiprinājums (2026-12-03): "Instalēju 1.2.2 uz Windows - .mpp atveras". Windows tilta
labojums pārbaudīts uz īsta datora.

## Nesaglabāto izmaiņu jautājums un "Atvērt nesenos" (2026-12-03)

Īpašnieka ziņojums: aizverot failu nav brīdinājuma par saglabāšanu; nav "atvērt nesen lietoto";
nevar atvērt vairākus projektus vienlaikus. Pirmie divi uzbūvēti; trešajam vajadzīgs lēmums par
pieeju (atsevišķi logi pret cilnēm), skat. zemāk.

### Kas uzbūvēts
- `apps/web/src/app/unsaved.ts` + `components/UnsavedDialog.tsx`: "Saglabāt izmaiņas failā …?"
  ar Saglabāt / Nesaglabāt / Atcelt (Radix dialogs, vienāds darbvirsmā un pārlūkā). `ensureSaved()`
  sargā Jauns, Atvērt…, nesen atvērto, ievilktos un OS atvērtos failus; "Saglabāt" raksta esošajā
  failā, ja formāts ir rakstāms, citādi prasa ceļu (.ovoproj).
- Darbvirsma: tīmeklis sūta `set_window_dirty`; Rust `CloseRequested` netīram logam → `prevent_close`
  + notikums `close-requested` → jautājums → `close_window` (destroy). Iebūvētais "Quit" macOS iet
  tieši uz `terminate:` bez jautājuma, tāpēc izvēlnē ir savs ieraksts `app.quit` (⌘Q / File →
  Aizvērt OvoProject) → jautājums → `quit_app`. Pārlūkā `beforeunload`.
- Tilts tiek apturēts tikai tad, kad aizveras pēdējais logs (gatavojoties vairākiem logiem).
- `apps/web/src/app/recent.ts`: pēdējie 10 ceļi `localStorage` (`ovoproject.recent`), tikai
  darbvirsmā. Fails → "Atvērt nesenos" apakšizvēlne (vienādiem nosaukumiem pievienota mape) +
  "Notīrīt sarakstu"; sākuma lapā saraksts ar ceļiem. Pazudis fails tiek izņemts no saraksta.
  Rust `MenuItemSpec.items` → ligzdotas apakšizvēlnes (`fill_submenu` rekursīvi).
- `newProject` tagad ir asinhrona ar jautājumu; `createNewProject` (sinhrona) OvoTask importam.

### Vairāki projekti — lēmums
Ieteikums: katrs projekts savā logā (kā MS Project / Project Plan 365): Atvērt…, kad logā jau ir
projekts, atver jaunu logu; izvēlne Logs uzskaita logus; tilts kopīgs. Alternatīva — cilnes vienā
logā — prasītu `session`/`ui` vienreizējo veikalu pārveidi par vairākiem dokumentiem (liela
pārbūve). Gaida īpašnieka izvēli.

## Vairāki projekti — katrs savā logā (2026-12-03)

Īpašnieka izvēle: "Atsevišķos logos". Kā MS Project: viens projekts vienā logā.

### Kas uzbūvēts
- Rust `open_new_window(path)`: logs `main-N` (kaskādē +32 px no izsaucēja, tāds pats izmērs),
  gaidāmais fails `PendingOpen.by_label`; `<new>` = tukšs projekts. `take_pending_open_files` tagad
  ir katram logam; komandrindas argumentus ņem tikai `main`. Capabilities logi `main`, `main-*`.
- Noteikums tīmeklī (`app/windows.ts` `shouldOpenHere`): fails nomaina loga saturu tikai tad, ja logā
  nekā nav vai ir neaiztikts jauns projekts; citādi Atvērt…, nesenie, ievilktie un OS atvērtie faili
  un Jauns iet uz jaunu logu. OS `Opened` notikumi iet tikai fokusētajam logam (vai pirmajam).
- Notikumi vienam logam: visi tīmekļa skati saņem visus notikumus, tāpēc `emit_window` liek
  mērķa `label` slodzē un `lib/tauri-events.ts` `listenHere` atmet svešos (`menu`, `open-files`,
  `close-requested`, `quit-requested`). Bez tā izvēlnes komanda izpildījās abos logos (atrasts testā:
  "Atvērt nesenos" radīja trešo logu).
- Izvēlne Logs: Rust pievieno pa ierakstam katram atvērtajam logam (`window.focus.<label>`, virsraksts
  = faila nosaukums); izvēlne tiek pārinstalēta, kad logs iegūst fokusu vai mainās nosaukums. Loga
  virsraksts "fails — OvoProject" (`setTitle`).
- Iziešana: `quit_app` fokusē nākamo netīro logu un sūta `quit-requested`; `QuitState` atceras, kuri
  jau atbildējuši; `cancel_quit` pie Atcelt. Tilts apstājas, kad aizveras pēdējais logs.

Pārbaudīts atkļūdošanas būvē (`eu.ovoproject.debug`): Jauns → otrs logs; Atvērt nesenos
neaiztiktā jaunā logā → nomaina turpat (paliek 2 logi, 1 tilts); Logs izvēlne uzskaita abus un
pārslēdz; izmaiņas 1. logā + Iziet → jautājums 1. logā, "Nesaglabāt" → lietotne un tilts beidzas.
Nav pārbaudīts: divi netīri logi vienlaikus (ķēde caur `quit-requested`), Windows.

## Versija 1.3.0 (2026-12-03)

Īpašnieka apstiprinājums "Jā, 1.3.0": `tauri.conf.json` 1.3.0, tags `v1.3.0`. Kopš 1.2.2: pogu
nosaukumi "Ievietot uzdevumu virs / zem", jautājums par nesaglabātām izmaiņām + "Atvērt nesenos",
katrs projekts savā logā.

Desktop #8 uz `v1.3.0` (`78f6d60`) zaļš visās platformās (12 min, Windows dūmu tests iekļauts);
Release **OvoProject 1.3.0** publicēts kā `Latest` ar 8 pielikumiem:
https://github.com/arnisveinbergs-bit/ovoproject/releases/tag/v1.3.0.

Īpašnieka apstiprinājums (2026-12-03, Mac ar 1.3.0): "divi logi un saglabāšanas jautājums strādā".
