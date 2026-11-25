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
