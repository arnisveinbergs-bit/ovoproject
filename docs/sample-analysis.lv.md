# Parauga faila analīze: `samples/ProjectGrindu2026_10_ver1.mpp`

Nolasīts ar MPXJ 16.11.0 (Java 21) 2026-11-25. Rīks: `tools/mpxj-inspect/Analyze.java`.

## Fails un projekts

| Lauks | Vērtība |
| --- | --- |
| Formāts | MPP, Microsoft Project 16 (2016/365 formāts) |
| Projekta nosaukums | ProjectGrindu2026_10_ver1 (virsraksts; `Name` tukšs) |
| Plāna sākums / beigas | 2025-09-24 08:00 → 2029-05-25 17:00 |
| Plānošanas virziens | no sākuma (`ScheduleFrom = start`) |
| Statusa datums | nav uzstādīts |
| Noklusētais kalendārs | Standard (Pr–Pk 08:00–12:00, 13:00–17:00; 8 h/dienā, 40 h/ned., 20 d./mēn.) |
| Valūta | USD ($) |
| Nedēļas sākums | svētdiena (Project noklusējums; aplikācijā jāņem no lokāles) |
| Noklusētais uzdevuma tips | Fixed Duration, nav effort-driven, visi uzdevumi auto-plānoti |
| Kritiskā slack robeža | 0 d, viens kritiskais ceļš |
| Pielāgotie lauki | **nav izmantots neviens** (Text1–30, Number, Date, Flag, Outline Code visi brīvi) → Text30 = "OvoTaskID" ir brīvs |

## Uzdevumi

| Rādītājs | Skaits |
| --- | --- |
| Uzdevumu rindas kopā (ieskaitot 9 tukšās rindas) | 517 |
| Nosaukti uzdevumi (bez projekta kopsavilkuma) | 507 |
| Kopsavilkuma (summary) uzdevumi | 104 |
| Lapu (leaf) uzdevumi | 403 |
| Atskaites punkti (milestones) | 13 |
| Hierarhijas līmeņi | 7 (1: 1, 2: 8, 3: 26, 4: 162, 5: 97, 6: 163, 7: 50) |
| Neaktīvi (Active = false) | 76 |
| Ar piezīmēm | 76 |
| Ar % izpildi > 0 | 4 (3 pabeigti 100 %) |
| Ar faktisko sākumu / beigām | 6 / 3 |
| Ilguma vienības | d: 323, w: 182, mo: 2 (daļskaitļi, piem. 10.13 d) |
| Uzdevumu tipi | Fixed Duration 263, Fixed Units 244 |
| Ierobežojumi | ASAP 366, Start No Earlier Than 109, Finish No Earlier Than 32 |
| Deadline | 0 |
| Kritiski | 45 |
| Bāzes plāns (Baseline 0) | sākums/beigas 356 uzdevumiem, ilgums/darbs/izmaksas visiem 507; Baseline 1–10 tukšs |
| Fiksētās izmaksas > 0 | 122 uzdevumi (kopā izmaksas > 0: 178) |
| Prioritāte | visiem 500 (noklusējums) |
| WBS | aizpildīts visiem, formāts "1.2.3" |

Struktūra (2. līmenis): The Project 2M Green field → Human resource; Choosing the right place for the factory; Getting Permits; Ready – Environmental impact assessment (M); Construction permission (M); Designing works; Infrastructure construction works; Construction of Production buildings.

Novērojumi:
- Agrākais uzdevuma sākums ir 2018-10-24 un vēlākās beigas 2029-08-01 (neaktīviem uzdevumiem), tāpēc laika skalai jābūt plašākai par projekta sākumu/beigām.
- Daudz daļskaitļu ilgumu (10.13 d, 685.74 d) – ilgumi iekšēji glabājami minūtēs, ne dienās.
- Beigu laiki 09:02:24, 10:04:24 u. tml. rāda, ka Project rēķina ar minūtēm/sekundēm un kalendāra stundām – mūsu dzinējam jādara tāpat, lai datumi sakristu.
- 9 tukšas rindas plāna beigās – jāsaglabā rindu numerācija.

## Atkarības

| Rādītājs | Skaits |
| --- | --- |
| Saites kopā | 383 |
| FS / SS / FF / SF | 307 / 60 / 13 / 3 |
| Ar lag ≠ 0 | 51 (dienās 28, nedēļās 23); negatīvs lag (lead) 1 |
| Saites uz kopsavilkuma uzdevumiem | 12 |
| Lapu uzdevumi bez priekšteča / bez pēcteča | 69 / 158 |

Visi četri saišu tipi un lag/lead reāli tiek lietoti, arī saites uz kopsavilkuma uzdevumiem.

## Resursi un piešķīrumi

- 13 resursi, visi tipa **Work**, max units 100 %, likmes 0 (izmaksas nāk tikai no fiksētajām izmaksām).
- 8 personas/uzņēmumi no Latvijas puses, 5 ar e-pastu (ovostar.eu / .ro / .ua, SEB Construct).
- Katram resursam savs kalendārs, kas atvasināts no Standard bez izņēmumiem.
- Piešķīrumi: 107 reāli (424 ieraksti; 317 ir Project "tukšie" piešķīrumi bez resursa), visi 100 % units, kontūra Flat, max 2 resursi uz uzdevumu.
- Pārslodze: 9 resursi atzīmēti kā overallocated (viens resurss ar 52 298 h darba).
- Nav material/cost resursu, nav likmju tabulu, nav timephased pielāgojumu.

## Kalendāri

16 kalendāri: Standard, Night Shift, "Unnamed Resource" (24 h) un 13 resursu kalendāri. Nav neviena izņēmuma (brīvdienas) un nav darba nedēļu variantu. Aplikācijai tomēr jāatbalsta izņēmumi un atkārtojošies izņēmumi, jo MSPDI/MPP tos satur.

## Skati, tabulas, filtri, grupas (saglabāti failā)

46 skati (Gantt Chart, Tracking Gantt, Task Sheet, Resource Sheet, Task/Resource Usage, Network Diagram, Calendar, Timeline, Team Planner, Sprint/Board skati...), 32 tabulas, 54 uzdevumu + 26 resursu filtri, 22 grupas. Gantt skata iestatījumi (fonti Calibri 11 / Segoe UI, laika skala Gadi/Gadi/Ceturkšņi, joslu stili) ir nolasāmi.
**MSPDI XML šos skatus nesatur** – tie saglabājas tikai, ja .mpp raksta ar Aspose uz oriģināla pamata.

## Round-trip tests (MPP → MSPDI XML → atpakaļ), MPXJ bez mūsu koda

| Salīdzinājums | Rezultāts |
| --- | --- |
| Uzdevumi / resursi / kalendāri | 517 / 14 / 16 → identiski |
| Sākuma un beigu datumi | 0 atšķirību |
| Bāzes plāns | 0 atšķirību |
| Saites | 383 → 383 |
| Ilgumi | 5 atšķirības tikai peldošā punkta noapaļošanā (10.13 d ↔ 10.1299999 d) |
| Piešķīrumi | 424 → 425 (MSPDI pievieno vienu ierakstu; jāpārbauda 3. fāzē) |
| Skati/tabulas | 46/32 → 0 (XML formāts tos nenes) |

XML rakstīšana aizņem ~0,3 s, fails 1,9 MB.
