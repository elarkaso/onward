# Nice-to-haves (po MVP)

Verze 1.15 · 7. 12. 2026 · navazuje na *Fáze 4 — Nice-to-haves (po MVP)* v rámci `ONWARD-IMPLEMENTACNI-PLAN-MVP.md`

Seřazeno podle závislostí, jinak podle poměru přínos / náklad. Každá položka staví na hotovém MVP. Poznámky uvádějí, co lze převzít ze stávající aplikace a kde se mění API.

Číslování: N3 se nepoužívá (už od verze 1.1). Položky N4–N13 odpovídají N3–N12 v tabulce fáze 4 v `ONWARD-IMPLEMENTACNI-PLAN-MVP.md`. Položky od N14 jsou jen v tomto seznamu.

| # | Položka | Náklad | Poznámka k realizaci |
|---|---|---|---|
| N24 | Hledání: filtr „Jen otevřené“ | S | Hledání zahrnuje i dokončené úkoly (`apps/api/src/read-models/views.js:65-83`). Přidat volitelný filtr do `apps/web/src/features/views/SearchPage.jsx` a API; aplikovat jej na serveru před výběrem výsledků, ne až na zobrazenou stránku. Volbu uložit do URL a klíče dotazu. Ověřit, že při stejném textu filtr najde otevřený úkol, vynechá hotový a zachová se po návratu z detailu. |
| N25 | Přejmenování úkolu přímo v řádku | S | Název jde dnes změnit jen v detailu úkolu (`apps/web/src/features/task-detail/TaskDetail.jsx`); `TaskRow.jsx` ani `useProjectShortcuts.js` úpravu názvu nenabízí. Přidat úpravu v řádku (`F2` a položka v nabídce řádku) přes existující `task.update`, v seznamu i na nástěnce. Enter uloží, Esc zruší, prázdný název se neuloží. Doplnit zkratku do `ShortcutsDialog.jsx`. Ověřit komponentový test včetně návratu fokusu na řádek a offline uložení. |
| N26 | Zkratky pro prioritu a termín na řádku | S | Vize chce „zkratky pro všechny běžné akce“ (`ONWARD-VIZE.md`, kap. 2). `useProjectShortcuts.js:142-209` nemá zkratku pro prioritu ani termín, rychlé termíny (Dnes, Zítra, Za týden) nabízí jen `DueMenu` v přehledech (`apps/web/src/features/views/ViewTaskRow.jsx:58-87`). Přidat zkratky pro prioritu (např. `1`–`3`, `0` zruší) a nabídku rychlého termínu nad úkolem ve fokusu. `DueMenu` znovu použít i v projektu. Jednoklávesové zkratky musí respektovat jejich vypínač (WCAG 2.1.4) a nekolidovat s existujícími. Ověřit, že zkratka odešle správný `task.update` a v archivu nic nedělá. |
| N27 | Pohled „Bez termínu“ | S | Úkoly bez termínu v přehledech nejsou (`reports-Nx/ONWARD-REPORT-N4-N5.md`, kap. 7: „by byl další čtecí model nad stejným indexem“). Přidat pohled otevřených úkolů bez termínu z aktivních projektů mimo archivované oddíly s položkou v navigaci a paletě `Ctrl+K`. Použít index `{ownerId, done, due}` a stejné omezení počtu jako ostatní pohledy. Ověřit API test: jen otevřené, bez archivu a archivovaných oddílů, izolace vlastníků. |
| N28 | Přepínač jazyka na přihlášení a registraci | S | Přihlášení ani registrace přepínač jazyka nemají (`reports-Nx/ONWARD-REPORT-N8-N9.md`, kap. 5). `LanguageSwitcher.jsx` je dnes jen v `ShortcutsDialog.jsx`. Přidat ho na obě stránky; volba se uloží stejně jako po přihlášení. Ověřit komponentový test změny `lang` na `<html>` a a11y e2e přihlašovací stránky. |
| N29 | Duplikace úkolu včetně pod-úkolů | M | Kopii jednoho úkolu nejde vytvořit; kopírování existuje jen pro oddíly při zakládání projektu (N22, `packages/domain/src/commands/projects.js`). Přidat příkaz `task.duplicate` s novými id pro celý podstrom (atributy, nehotové). Kopie se zařadí hned za originál a funguje i offline. Kontrolovat kvóty (TS6) a archiv. Doplnit položku do nabídky řádku a palety. Ověřit doménový test pořadí, nových id a `done=false` a „Zpět“. |
| N30 | Archivovaný oddíl: procházení a smazání v UI | M | Dialog archivovaných oddílů (`apps/web/src/features/project/ProjectDialogs.jsx:231-287`) ukazuje jen název, počet a obnovení. Úkoly oddílu najde jen hledání a smazat archivovaný oddíl jde jen přes API (`reports-Nx/ONWARD-REPORT-N14-N16.md`, kap. 7). Přidat zobrazení úkolů archivovaného oddílu jen pro čtení a jeho smazání do koše s potvrzením. Ověřit, že úkoly nejde měnit, smazaný oddíl jde obnovit z koše a čtečka oznámí strom stejně jako u aktivního oddílu. |
| N31 | Import do existujícího projektu | M | Import vždy zakládá nový projekt (`reports-Nx/ONWARD-REPORT-N1-N2.md`, kap. 6; `apps/api/src/routes/transfer.js`). Přidat volbu cílového projektu a oddílu do `TransferDialog.jsx` a příkaz, který kontroluje archiv (I5), archivovaný oddíl, kvóty a limity importu. „Zpět“ vrátí celý import. Ověřit API test: import do archivovaného projektu nebo oddílu vrátí 409, kvóta se kontroluje před zápisem. |
| N32 | Nastavitelná hustota řádků | S | Vize uvádí „nastavitelná hustota řádků“ v roadmapě (řádek „Vzhled“). Řádek má pevné rozměry (`apps/web/src/features/project/TaskRow.module.css`). Přidat volbu Běžná / Kompaktní uloženou v zařízení (jako téma) a řešenou tokeny. Dotykové cíle na mobilu zůstanou 44 px. Ověřit a11y e2e (velikost cílů, WCAG 2.5.8) v obou režimech. |
| N33 | Barva projektu | M | Vize uvádí „barva / ikona projektu“ v roadmapě. Projekt má jen `name` (`packages/domain/src/schemas.js`) a v navigaci iniciálu (`Sidebar.jsx:39`). Přidat volbu barvy z pevné palety tokenů (ne libovolný hex) pro iniciálu v navigaci a kartu projektu. Barva nesmí nést význam sama. Doplnit export / import. Ověřit kontrast všech barev v obou tématech (`tokens/contrast-pairs.json`). |
| N34 | Rychlé přidání ze systému (zkratka aplikace, sdílení) | M | Vize uvádí „globální zkratka / widget“ v roadmapě (řádek „Rychlost“). Manifest PWA (`apps/web/vite.config.js:42`) nemá `shortcuts` ani `share_target`. Přidat zkratku aplikace „Nový úkol“ a cíl sdílení, který otevře rychlé zadání s předvyplněným textem nebo odkazem. Text omezit délkou názvu, poznámku vytvořit z odkazu. Ověřit jednotkový test zpracování parametrů a ruční test na Androidu. |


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

Úpravy v rámci verze 1.13:
položky N19 (nabídka oddílů na mobilní nástěnce), N20 (rychlá změna termínu), N21 (výběr cíle přesunu), N22 (projekt podle vzoru) a N23 (rozsah Nadcházejících) hotové a odstraněny ze seznamu, viz [`ONWARD-REPORT-N19-N23.md`](reports-Nx/ONWARD-REPORT-N19-N23.md). N17, N18 a N24 zůstávají otevřené.

Úpravy v rámci verze 1.14:
položky N17 (paleta příkazů) a N18 (živá synchronizace) hotové a odstraněny ze seznamu, viz [`ONWARD-REPORT-N17-N18.md`](reports-Nx/ONWARD-REPORT-N17-N18.md). Zůstává N24.

Úpravy v rámci verze 1.15:
přidány N25–N34 z porovnání roadmapy v `ONWARD-VIZE.md` a omezení v reportech s implementací: úprava názvu v řádku, zkratky priority a termínu, pohled „Bez termínu“, jazyk na přihlášení, duplikace úkolu, archivované oddíly v UI, import do projektu, hustota řádků, barva projektu a rychlé přidání ze systému. Větší funkce z roadmapy (opakování, štítky, hromadné akce, připomínky, Markdown, přílohy) jsou v [`FEATURES.md`](FEATURES.md).
