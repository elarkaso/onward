# Nice-to-haves (po MVP)

Verze 1.12 · 6. 12. 2026 · navazuje na *Fáze 4 — Nice-to-haves (po MVP)* v rámci `ONWARD-IMPLEMENTACNI-PLAN-MVP.md`

Seřazeno podle závislostí, jinak podle poměru přínos / náklad. Každá položka staví na hotovém MVP. Poznámky uvádějí, co lze převzít ze stávající aplikace a kde se mění API.

Číslování: N3 se nepoužívá (už od verze 1.1). Položky N4–N13 odpovídají N3–N12 v tabulce fáze 4 v `ONWARD-IMPLEMENTACNI-PLAN-MVP.md`. Položky od N14 jsou jen v tomto seznamu.

| # | Položka | Náklad | Poznámka k realizaci |
|---|---|---|---|
| N19 | Nástěnka na mobilu: přepínač oddílů jako rozbalovací nabídka | S | Dnes je nad sloupci řada záložek-pilulek se všemi oddíly (`ProjectBoard` v `features/project/ProjectBody.jsx`, `<nav>` + `.boardTabs` / `.boardTab` v `ProjectPage.module.css`, report N14–N16, kap. 3.4). Při víc oddílech se řada posouvá do strany, každá pilulka má 44 px a s rámečkem a výplní působí těžkopádně. Navrhuju ji nahradit jedním řádkem: název aktuálního oddílu, pozice („2 / 5“) a šipka ▾. Klepnutí otevře nabídku (React Aria `MenuTrigger` + `Popover`, vzor `ui/Menu.jsx`; na úzké obrazovce případně jako spodní panel): všechny oddíly s počtem otevřených úkolů, aktuální označený (`menuitemradio` / `aria-checked`), sbalené ztlumené. Výběr volá dnešní `showColumn(index)`. Spodní část zůstane, jak je: sloupec na šířku obrazovky, `scroll-snap`, přepnutí lehkým swipem; řádek nabídky se při posouvání aktualizuje stávajícím `onScroll`. Volitelně tečky pod řádkem jako ukazatel pozice (jen dekorace, `aria-hidden`). Design minimalistický: bez rámečku a výplně, text v barvě nadpisu oddílu, dotyková plocha ale dál aspoň 44 px. Desktop se nemění (záložky se tam nezobrazují). Upravit E2E `board.spec.js` (test `@mobile`: místo `navigation` „Oddíly nástěnky“ tlačítko nabídky a položka „Hotovo“) a axe na mobilní nástěnce; komponentový test: výběr položky posune sloupec, swipe změní text tlačítka. |
| N20 | Změnit termín přímo z „Dnes“ a „Nadcházející“ | S | Řádek v přehledu umí dokončení, změna termínu vyžaduje otevření detailu (`apps/web/src/features/views/ViewTaskRow.jsx`, `apps/web/src/features/task-detail/TaskDetail.jsx:198-225`). Nabídnout Dnes, Zítra, Za týden a Bez termínu. Použít stávající `task.update` a nabídnout „Zpět“; vlastní datum zůstane v detailu. Ověřit, že odložení na zítra přesune úkol do Nadcházejících a „Zpět“ ho vrátí. |
| N21 | „Přesunout do…“ nabídne nejdřív oddíly aktuálního projektu | S | `apps/web/src/features/move-dialog/MoveDialog.jsx:19-48` přebírá pořadí z navigace; jiný projekt tak může nabídnout stejně pojmenovaný oddíl jako první. Dát aktuální projekt nahoru i při hledání, označit současný oddíl a neprovést přesun bez výslovného výběru jiného cíle. Ověřit klávesnicí dva projekty s oddílem „Backlog“ i projekt bez dalšího oddílu. |
| N22 | Založit nový projekt podle existujícího | S | Dialog dnes nabízí jen Prázdný a Kanban (`apps/web/src/features/projects/NewProjectDialog.jsx`). Přidat výběr aktivního projektu, ze kterého se převezmou názvy a pořadí nearchivovaných oddílů, rozvržení a nastavení oddílu pro dokončené. Úkoly se nekopírují. Použít `project.create` s novými ID a vazbu na oddíl pro dokončené přemapovat. Má-li zdroj víc než 20 nearchivovaných oddílů, vysvětlit limit místo tichého vynechání oddílů. |
| N23 | „Nadcházející“ na 7, 14 nebo 30 dní | S | Web pevně používá 14 dní (`apps/web/src/features/views/ViewPages.jsx:13-14`), API umí 1–90 (`apps/api/src/routes/views.js:6-11`). Přidat volbu do hlavičky, uložit ji v zařízení a zahrnout `days` do URL požadavku i klíče offline cache. Ověřit odlišné výsledky a texty pro každý rozsah a zachování volby při obnovení stránky. |
| N24 | Hledání: filtr „Jen otevřené“ | S | Hledání zahrnuje i dokončené úkoly (`apps/api/src/read-models/views.js:65-83`). Přidat volitelný filtr do `apps/web/src/features/views/SearchPage.jsx` a API; aplikovat jej na serveru před výběrem výsledků, ne až na zobrazenou stránku. Volbu uložit do URL a klíče dotazu. Ověřit, že při stejném textu filtr najde otevřený úkol, vynechá hotový a zachová se po návratu z detailu. |
| N17 | Paleta příkazů `Ctrl+K` | M | Princip „rychlost před funkcemi“. Jeden dialog: skok na projekt, oddíl (hledání jako v `MoveDialog`) a úkol (`/api/search`, N5) + akce (nový úkol, nový projekt, Dnes, Nadcházející, Koš, téma, jazyk). Zkratka `$mod+k` vedle `$mod+z` v `Shell.jsx` (funguje i při vypnutých jednoklávesových zkratkách). Offline jen projekty a oddíly z cache. |
| N18 | Živá synchronizace mezi zařízeními | M | Dnes se data obnoví jen po fokusu okna (`refetchOnWindowFocus`, architektura riziko 7). API přidá SSE `GET /api/events`: po potvrzení transakce v `runCommand`, `undo`, importu a obnovení z koše pošle vlastníkovi `{ projectIds, rev }`; klient invaliduje dotčené dotazy (`invalidateDerived` + projekt), vlastní změny pozná podle `opId` a ignoruje, s rozpracovanými mutacemi (offline fronta, N7) čeká. Jedna instance API: emitter v paměti; víc instancí: change streams (replica set `rs0` už běží). Ověřit, že `encode` v `Caddyfile` stream nebufferuje. Odvolání přihlášení musí spojení ukončit: od TS7 je přihlášení záznam v kolekci `sessions` (`request.sessionId`), který mažou odhlášení, odvolání jednoho i ostatních zařízení, změna hesla a smazání účtu; spojení se zaregistruje pod id přihlášení a tyto cesty ho zavřou. Otevřené spojení je jeden požadavek, limit `USER_RATE_LIMIT` (TS6) ho nevyčerpá. |


Instrukce pro AI Agenta:
V případě zadání některé z těchto položek Nx vypracuj implementační report a tento seznam uprav podle stavu položky (tj. v případě úspěšného vyhotovení položky tu položku smaž)

Úpravy v rámci verze 1.1:
položka N2 rozšířena o formát CSV

Úpravy v rámci verze 1.2:
položky N1 (tmavé téma) a N2 (export / import JSON + CSV) hotové a odstraněny ze seznamu, viz `ONWARD-REPORT-N1-N2.md`

Úpravy v rámci verze 1.3:
položky N4 (pohledy „Dnes“ a „Nadcházející“) a N5 (vyhledávání) hotové a odstraněny ze seznamu, viz `ONWARD-REPORT-N4-N5.md`. Vyhledávání místo textového indexu MongoDB (bez podpory češtiny a hledání části slova) používá regulární výraz nezávislý na diakritice.

Úpravy v rámci verze 1.4:
položky N6 (koš) a N7 (offline / PWA) hotové a odstraněny ze seznamu, viz `ONWARD-REPORT-N6-N7.md`. Koš pokrývá smazané úkoly, oddíly a projekty (30 dní); obnovení jiných starších akcí do rozsahu nepatří.

Úpravy v rámci verze 1.5:
položky N8 (angličtina) a N9 (řazení podle termínu / priority, „Skrýt dokončené“) hotové a odstraněny ze seznamu, viz `ONWARD-REPORT-N8-N9.md`. Překlady jsou bez knihovny (`Intl.PluralRules`, `Intl.DateTimeFormat`); řazení a skrytí si pamatuje zařízení pro každý projekt zvlášť.

Úpravy v rámci verze 1.6:
položky N10 (rychlé zadání) a N11 (více uživatelů a registrace) hotové a odstraněny ze seznamu, viz `ONWARD-REPORT-N10-N11.md`. Rychlé zadání rozpoznává jen konec názvu; „více uživatelů“ znamená oddělené účty (registrace, změna hesla, smazání účtu), ne sdílení projektů.

Úpravy v rámci verze 1.7:
položky N12 (CI) a N13 (zanoření tažením) hotové a odstraněny ze seznamu, viz `ONWARD-REPORT-N12-N13.md`. Seznam je prázdný. Součástí je kontrola reportů N1–N13 a narovnání nalezených nesrovnalostí (tamtéž, kap. 4); doplněno vysvětlení chybějícího N3.

Úpravy v rámci verze 1.8:
přidány položky N14 (nástěnka, fáze 1), N15 (šablony oddílů), N16 (nástěnka, fáze 2: oddíl pro dokončené, archivace oddílu), N17 (paleta příkazů `Ctrl+K`) a N18 (živá synchronizace). Pořadí odpovídá závislostem (N15 a N16 navazují na N14), ne čistě poměru přínos / náklad.

Úpravy v rámci verze 1.9:
položky N14 (nástěnka, fáze 1), N15 (šablony oddílů) a N16 (oddíl pro dokončené, archivace oddílu) hotové a odstraněny ze seznamu, viz `docs/reports-Nx/ONWARD-REPORT-N14-N16.md`. Znovu otevřený úkol z oddílu pro dokončené se vrací do oddílu, odkud přišel; archivovaný oddíl je jen pro čtení a najde ho hledání. Před N14 se `ProjectPage.jsx` rozdělil na tělo stránky (seznam / nástěnka) a dialogy.

Úpravy v rámci verze 1.10:
N18 upraveno podle TS7 (přihlášení jako záznam v `sessions`, spojení ukončí jeho smazání), viz `docs/reports-TSx/ONWARD-REPORT-TS6-TS10.md`.

Úpravy v rámci verze 1.11:
přidána položka N19 (přepínač oddílů mobilní nástěnky jako rozbalovací nabídka místo řady záložek). Je na začátku seznamu: malý náklad, nezávisí na N17 ani N18.

Úpravy v rámci verze 1.12:
přidány N20–N24: změna termínu z přehledů, nabídka přesunu s aktuálním projektem nahoře, vlastní vzor projektu, rozsah Nadcházejících a filtr otevřených úkolů.
