# Onward — report z implementace N14 (nástěnka), N15 (šablony oddílů) a N16 (oddíl pro dokončené, archivace oddílu)

Verze 1.0 · 5. 12. 2026 · navazuje na `ONWARD-NICE-TO-HAVES.md` (v1.8) a předchozí reporty (`…-MVP`, `…-N1-N2` … `…-N12-N13`, `docs/reports-TSx/…-TS1-TS5`)

Stejný styl jako dříve: nejdřív „proč“, potom „jak“ na skutečném kódu. Tři položky tvoří jeden celek: N14 přidává nástěnku, N15 projekt, který se na ní rovnou otevře, a N16 sloupec „Hotovo“, který se plní sám. Doména se proto měnila jen jednou a všechny tři položky z ní vycházejí.

## 1. Shrnutí

| Položka | Co uživatel dostal |
|---|---|
| **N14** Nástěnka | V menu „Zobrazení“ jde přepnout Seznam / Nástěnka. Volba se ukládá do projektu, takže platí na všech zařízeních. Na nástěnce je oddíl sloupec a úkol nejvyšší úrovně karta (pod-úkoly jako `n/m`). Karty se přetahují myší, dotykem i klávesnicí (←/→ sousední sloupec, Alt+←/→ přesun karty). Sbalený sloupec je úzký svislý pruh. Na mobilu je sloupec skoro na šířku obrazovky a nad sloupci jsou záložky oddílů. |
| **N15** Šablony oddílů | Dialog „Nový projekt“ nabízí šablonu: **Prázdný** (oddíl Úkoly, seznam) nebo **Kanban** (Backlog · Tento týden · Hotovo, nástěnka, Hotovo jako oddíl pro dokončené). Názvy oddílů jsou v jazyce uživatele. |
| **N16** Oddíl pro dokončené a archivace | Libovolný oddíl jde v jeho menu nastavit jako oddíl pro dokončené. Dokončený úkol se pak do něj přesune (jedno „Zpět“), přetažení do něj úkol dokončí a vytažení ven ho znovu otevře. Oddíl jde archivovat: zmizí ze seznamu, nástěnky, pohledů i počtů a jeho úkoly jsou jen pro čtení. Obnovit ho jde z menu projektu („Archivované oddíly (n)…“). |

| Kontrola | Výsledek |
|---|---|
| Unit testy domény | 261/261 (22 nových v `board-done-archive.test.js`, 1 upravený: starý tvar `project.create`) |
| Integrační testy API (skutečná MongoDB) | 90/90 (6 nových v `board.test.js`) |
| Komponentové testy FE | 143/143 (4 nové) |
| E2E v prohlížeči | 36/36 (6 nových v `board.spec.js`, 1 upravený kvůli sdíleným datům, viz 6) |
| ESLint, `prettier --check .` | čisté |

## 2. Doména (společný základ)

| Kde | Změna |
|---|---|
| projekt | `view: 'list' \| 'board'` (N14), `doneSectionId: string \| null` (N16) |
| oddíl | `archivedAt: string \| null` (N16) |
| úkol | `doneFromSectionId: string \| null` (N16): odkud úkol přišel do oddílu pro dokončené |
| příkazy | `project.view` (předvolba, bez operace), `project.doneSection`, `section.archive`, `section.restore` (s operací, tedy se „Zpět“) |
| `project.create` | `sections: [{ id, name }]` (1–20), `view`, `doneSectionId` místo jednoho `sectionId` |
| chyba | `SECTION_ARCHIVED` (409) |
| invarianty | I1 počítá jen aktivní oddíly. Nové I10: archivovaný oddíl je jen pro čtení (architektura 2.3). |

**Migrace nebyla potřeba.** Chybějící pole znamená výchozí hodnotu: projekt bez `view` je seznam, oddíl bez `archivedAt` je aktivní, projekt bez `doneSectionId` oddíl pro dokončené nemá.

**`sectionsOf` vrací jen aktivní oddíly.** Archivované oddíly mají zmizet téměř všude: ze seznamu, nástěnky, Alt+↑/↓ přes hranici oddílu, „Přesunout do…“, rychlého přidání, průběhu projektu i cíle obnovy z koše. Bylo proto bezpečnější změnit výchozí funkci a archivované vracet zvlášť (`archivedSectionsOf`) než hlídat každé volání. Celý počet oddílů potřebuje jen `deleteCounts` u projektu, protože smazání projektu smaže i archivované oddíly.

## 3. N14 — nástěnka

### 3.1 Rozdělení `ProjectPage.jsx` předem

Podle zadání se nejdřív rozdělil `ProjectPage.jsx` (622 ř.), aby se seznam a nástěnka lišily jen tělem stránky:

| Soubor | Obsah |
|---|---|
| `ProjectPage.jsx` | načtení, stav S2 (`rowsBySection`, roving tabindex, kontext), zkratky, hlavička, menu projektu, detail; vybere tělo podle `project.view` |
| `ProjectBody.jsx` | `ProjectList` a `ProjectBoard`. Sdílejí `SectionCard`, `ProjectDnd`, řádek „+ Oddíl“ i prázdný stav. |
| `ProjectDialogs.jsx` | `useProjectDialogs()` + menu řádku, D3, rychlé přidání, přejmenování a smazání oddílu i projektu, archivované oddíly (N16) |

Nástěnka nemá vlastní komponentu sloupce. Sloupec je `SectionCard` s `ctx.layout === 'board'`: stejná hlavička, menu, řádek přidání i skupina „Dokončené“, jen jiné CSS a sbalený stav. Karty jsou `TaskRow` (`role="treeitem"`), takže fungují všechny zkratky řádku (mezerník, Enter, Del, M, Ctrl+Z) i detail. `sectionRows(…, { topLevelOnly: true })` dává jen úkoly nejvyšší úrovně. Nově u nich `hasChildren` je `false`, takže karta (ani řádek na mobilu, kde se pod-úkoly také nezobrazují) nemá šipku rozbalení, která nic neukáže.

### 3.2 Tažení

- `ProjectDnd` dostal `horizontal`: sloupce řadí `horizontalListSortingStrategy`, karty `indentable={false}`, takže vodorovný posun nemění hloubku. Detekce kolizí zůstala: karta pod ukazatelem rozhoduje polovinou výšky před / za, prázdné místo sloupce = konec sloupce.
- Přesun je `task.move { sectionId, parentId: null, afterId }`, tedy stejný příkaz jako v seznamu. Zpět, offline fronta i `rev` fungují beze změny.

### 3.3 Klávesnice

| Klávesa | Seznam | Nástěnka |
|---|---|---|
| ↑ / ↓ | řádek nad / pod (přes oddíly) | karta nad / pod ve sloupci (každý sloupec je vlastní `data-tree-root`) |
| ← / → | sbalit / rozbalit, k rodiči | karta na stejné výšce v nejbližším neprázdném sloupci (`neighbourColumnRow`) |
| Alt+↑ / Alt+↓ | posun, na hranici do sousedního oddílu | posun jen uvnitř sloupce |
| Alt+← / Alt+→ | – (prohlížeč: zpět / vpřed) | karta do sousedního sloupce na stejnou výšku, nebo na konec kratšího (`columnStepTarget` v doméně); sbalený cílový sloupec se rozbalí |

Karta přesunutá do jiného sloupce je nový prvek DOM. Fokus se na ni vrací až po promítnutí změny do cache, a to ve chvíli, kdy se v cílovém sloupci vykreslí (`focusWhenRendered`). Dvě rychlé Alt+→ tak nepropadnou. První verze s pevným zpožděním dvou snímků v E2E selhávala zhruba v polovině běhů.

Řádky přehledu zkratek (D4) jsou doplněné o ←/→ a Alt+←/→.

### 3.4 Mobil

Sloupec má šířku obrazovky bez 24 px, takže je vidět kousek dalšího sloupce. Kontejner má `scroll-snap-type: x mandatory`. Nad nástěnkou jsou záložky oddílů (`<nav>` s tlačítky a `aria-current`, ne ARIA tabs, protože všechny sloupce jsou vykreslené). Záložka posune sloupec do záběru a aktuální záložka se při posouvání přepočítá podle sloupce u levého okraje.

### 3.5 Sbalený sloupec

Sbalený sloupec je úzký pruh 48 px se svislým názvem a počtem. Celý pruh je tlačítkem „Rozbalit“ a dál je cílem tažení (upuštění = konec oddílu). Přístupné jméno skládá viditelný text se skrytými slovy („Rozbalit oddíl | Úkoly | 0 | otevřených úkolů“). Verze s `aria-label` neprošla axe pravidlem *label-content-name-mismatch* (WCAG 2.5.3), proto přibyly plurály bez čísla `count.tasksWord`, `count.openTasksWord`.

## 4. N15 — šablony oddílů

- **Doména:** `PROJECT_TEMPLATES` (`empty`, `kanban`) a `projectFromTemplate(id, { id, name, locale, newId })` sestaví vstup `project.create`. Názvy oddílů jsou data v jazyce uživatele, stejně jako `DEFAULT_NAMES` (N8), a proto žijí v doméně, ne v katalogu UI.
- **D1:** `NameDialog` dostal volitelné `children` pod polem názvu. Výběr šablony je `RadioGroup` (React Aria, šipky mezi volbami) s popisem každé šablony. Výchozí je „Prázdný“ a po zavření dialogu se k němu vrací. Enter v názvu dál zakládá projekt. Po založení se otevře řádek přidání prvního oddílu (Backlog).
- **Starší klienti:** schéma `project.create` přijme i původní tvar `{ id, sectionId, sectionName? }` a převede ho na jeden oddíl. Nejde o návrat ke starému tvaru uvnitř kódu: klient ho nikde neposílá. Potřebují ho dva klienti mimo náš dosah: PWA, která běží ve staré verzi, dokud uživatel nepotvrdí aktualizaci (N7, `registerType: 'prompt'`), a změny založené ve staré verzi, které čekají v offline frontě v IndexedDB. Proto `http.js` posílá celý vstup příkazu, ne vybraná pole. Fronta tak doručí i starý tvar a server ho převede. Testováno v doméně i v API.

## 5. N16 — oddíl pro dokončené a archivace oddílu

### 5.1 Oddíl pro dokončené

```mermaid
stateDiagram-v2
  direction LR
  Otevřený: otevřený úkol v oddílu X
  Hotový: hotový v oddílu pro dokončené (doneFromSectionId = X)
  Otevřený --> Hotový: CompleteTask / přetažení do oddílu
  Hotový --> Otevřený: ReopenTask (začátek X) / přetažení ven
```

- **Dokončení** úkolu nejvyšší úrovně ho s podstromem přesune na začátek oddílu pro dokončené (I2) a dokončí i potomky (I4). Je to jeden příkaz, tedy jedna operace a jedno „Zpět“. Pod-úkol zůstane na místě. Pokud úkol v oddílu pro dokončené už je, nic se nepřesouvá.
- **Rozhodnutí: znovu otevřený úkol se vrací.** Zadání nechávalo otevřené, jestli úkol zůstane, nebo se vrátí. Vrací se na začátek oddílu, odkud přišel (`doneFromSectionId`). Pokud ten oddíl mezitím zmizel nebo byl archivován, vrátí se do prvního jiného aktivního oddílu. Otevřená karta ve sloupci „Hotovo“ by odporovala jeho smyslu. Začátek oddílu proto, že znovu otevřená práce obvykle potřebuje pozornost. Potomci zůstanou hotoví, stejně jako u `ReopenTask` v MVP.
- **Přetažení** otevřeného úkolu nejvyšší úrovně do oddílu ho dokončí (i s potomky). Vytažení hotového úkolu ven ho znovu otevře (potomci zůstanou). Úkol si zachová místo, kam ho uživatel pustil.
- **Zobrazení:** v oddílu pro dokončené jsou hotové úkoly obsahem oddílu. Tvoří hlavní seznam v ručním pořadí (nově dokončené nahoře), jdou táhnout a skupina „Dokončené (n)“ tu není. Hlavička má štítek „Dokončené“ a počet karet. Řádek přidání ani tlačítko + tu nejsou: nový úkol by byl otevřený v oddíle pro hotové. „Skrýt dokončené“ (N9) platí i tady.
- **Konec oddílu pro dokončené:** smazání nebo archivace oddílu nastavení zruší ve stejné operaci, takže „Zpět“ ho vrátí.
- **Toast** po dokončení počítá jen nově dokončené pod-úkoly. Přesun mění i už hotové pod-úkoly a ty dřív hlásil jako „včetně n pod-úkolů“.

### 5.2 Archivace oddílu

| Kde | Chování |
|---|---|
| příkazy | `section.archive` / `section.restore` (s operací). Poslední aktivní oddíl archivovat ani smazat nejde (`LAST_SECTION`). Archivovaný oddíl smazat jde (I1 se ho netýká). |
| jen pro čtení | Vytvoření, úprava, dokončení, znovuotevření, smazání a přesun úkolu z archivovaného oddílu i do něj, přejmenování a přesun oddílu → 409 `SECTION_ARCHIVED`. Sbalení (předvolba) jde. |
| pořadí | `rank` se při archivaci nemění, obnovený oddíl se vrátí na své místo. |
| API | Souhrny projektů nepočítají úkoly archivovaných oddílů (`open`, `done`, termíny…) a `include=sections` je nevrací, takže zmizí i z cílů přesunu. Pohledy Dnes a Nadcházející je vynechají. Hledání je najde a vrací `context.sectionArchived` (řádek výsledku má zakázané zaškrtnutí, detail je jen pro čtení). Stejné počty počítá optimisticky i klient (`patchListStats`). |
| UI | menu oddílu „Archivovat oddíl“ → toast se „Zpět“; menu projektu „Archivované oddíly (n)…“ → dialog se seznamem, počtem úkolů a „Obnovit“ |
| koš | Úkol, jehož oddíl je archivovaný, se z koše obnoví do prvního aktivního oddílu (jako když oddíl zmizel). |
| záloha JSON | Export nese `view`, `doneSectionId` a `archivedAt`. Import je zachová a do projektu, který by neměl žádný aktivní oddíl, přidá „Úkoly“ (I1). CSV exportuje jen aktivní oddíly. |

## 6. Testy

| Úroveň | Soubor | Co hlídá |
|---|---|---|
| unit (doména) | `board-done-archive.test.js` | N15: pořadí oddílů, view, doneSectionId, odmítnutí (žádný oddíl, duplicitní id, cizí doneSectionId), obě šablony v cs i en. N14: `project.view` bez operace i v archivu; `columnStepTarget` (stejná výška, konec kratšího sloupce, krajní sloupec, pod-úkol, přeskočení archivovaného oddílu). N16: dokončení přesune podstrom na začátek, pod-úkol zůstane, znovuotevření vrátí (i do náhradního oddílu), tažení dovnitř / ven, nastavení a zrušení, smazání / archivace zruší oddíl pro dokončené; archivace (skrytí, průběh, obnovení, jen pro čtení u 9 příkazů, I1, koš); export a import. |
| unit (doména) | `projects-sections.test.js` | starý tvar `project.create` (`sectionId`, `sectionName`) dál funguje |
| API | `board.test.js` | `project.create` se šablonou i ve starém tvaru; `PATCH {view}` bez operace i v archivu, neplatná hodnota 400; dokončení → oddíl pro dokončené, „Zpět“, znovuotevření; `PUT …/done-section` (cizí oddíl 404, smazání oddílu nastavení zruší); archivace: souhrny, `include=sections`, Dnes, hledání se `sectionArchived`, 409 `SECTION_ARCHIVED`, `LAST_SECTION`, obnovení |
| komponentové | `viewOptions.test.jsx` | rozvržení Nástěnka: hned v cache a `PATCH {view}` na server; `sectionRows` pro nástěnku (jen nejvyšší úroveň, bez rozbalení, `n/m`) a oddíl pro dokončené (hotové jako obsah, „Skrýt dokončené“) |
| komponentové | `NewProjectDialog.test.jsx` | výchozí šablona, Kanban: tři oddíly, nástěnka, Hotovo jako oddíl pro dokončené |
| E2E | `board.spec.js` | šablona Kanban, dokončení → Hotovo, Ctrl+Z, znovuotevření; klávesnice (←/→, Alt+→, Alt+↑ jen ve sloupci, Alt+→ do Hotovo = dokončení); tažení myší mezi sloupci; přepnutí rozvržení přežije obnovení stránky; sbalený pruh; archivace a obnovení oddílu i hledání jen pro čtení; mobil se záložkami. Na nástěnce, pruhu, dialogu archivovaných oddílů a mobilní nástěnce běží axe. |

**Úprava existujícího E2E:** `flows.spec.js` přesouval úkol do oddílu „Backlog“ tak, že napsal „Back“ a stiskl Enter. E2E testy sdílejí jednu databázi a projekty ze šablony Kanban mají oddíl „Backlog“ taky, takže Enter vybral cizí projekt. Test teď volí oddíl ve skupině svého projektu. Druhý střet byl v názvu projektu: „Archivace oddílu“ odpovídal hledanému odkazu `/Archiv/`. Projekt se proto jmenuje „Odložené oddíly“.

**Alt v Chromiu:** po stisku Alt hlásí Chromium okno jako neaktivní a `toBeFocused` selže, i když fokus je správně. Test proto kontroluje `document.activeElement` (sloupec i název karty).

## 7. Omezení

- **Nástěnka ukazuje jen úkoly nejvyšší úrovně.** Pod-úkoly jsou vidět v detailu a jako `n/m`. Zanořit kartu jde (Ctrl+] nebo menu), karta pak zmizí do `n/m` předchozí karty.
- **Řazení podle termínu / priority** (N9) na nástěnce vypíná tažení i Alt+šipky stejně jako v seznamu.
- **Šířka sloupce** je pevná (296 px), nedá se měnit tažením.
- **Archivovaný oddíl nejde procházet** jako celek. Jeho úkoly najde hledání a otevřou se v detailu jen pro čtení. Smazat archivovaný oddíl jde jen přes API (v UI ho nejdřív obnovit).
- **Nový úkol v oddílu pro dokončené** nejde přidat z UI. Doména to nezakazuje: oddíl, který se pro dokončené nastaví dodatečně, si otevřené úkoly ponechá.
- **„Přesunout do…“ řadí skupiny podle pořadí projektů.** Stejně pojmenované oddíly (např. Backlog z šablony) z různých projektů tak mohou být před oddílem aktuálního projektu.
- **Kontrakt API** (TS18): nové trasy hlídají API testy, chybí obecná kontrola shody `http.js` s trasami.

## 8. Kudy do kódu

| Soubor | Obsah |
|---|---|
| `packages/domain/src/schemas.js` | `PROJECT_VIEWS`, `project.create` se `sections` (a převod starého tvaru), nové příkazy |
| `packages/domain/src/commands/projects.js` | `createProject`, `PROJECT_TEMPLATES`, `projectFromTemplate`, `setProjectView`, `setDoneSection` |
| `packages/domain/src/commands/sections.js` | I1 nad aktivními oddíly, `archiveSection`, `restoreSection`, zrušení oddílu pro dokončené |
| `packages/domain/src/commands/tasks.js` | `assertEditable`, přesun do / z oddílu pro dokončené (`completeTask`, `reopenTask`, `moveTask`) |
| `packages/domain/src/commands/guards.js` | `assertSectionActive`, `doneSectionOf` |
| `packages/domain/src/tree.js`, `moves.js` | `sectionsOf` (aktivní), `archivedSectionsOf`, `boardCards`, `columnStepTarget` |
| `packages/domain/src/transfer/json.js`, `plan.js` | záloha s `view`, oddílem pro dokončené a archivovanými oddíly |
| `apps/api/src/routes/projects.js`, `sections.js` | `PATCH {view}`, `PUT …/done-section`, `…/archive`, `…/restore` |
| `apps/api/src/read-models/project-summaries.js`, `views.js`, `task-context.js` | archivované oddíly mimo počty, cíle přesunu a pohledy; `sectionArchived` v hledání |
| `apps/web/src/features/project/ProjectPage.jsx`, `ProjectBody.jsx`, `ProjectDialogs.jsx` | rozdělená S2, seznam a nástěnka, dialogy a archivované oddíly |
| `apps/web/src/features/project/SectionCard.jsx` (+ `.module.css`) | sloupec, sbalený pruh, oddíl pro dokončené, menu oddílu |
| `apps/web/src/features/project/model.js` | `sectionRows`: `topLevelOnly` bez rozbalení, `doneSection` |
| `apps/web/src/features/project/dnd.jsx`, `ProjectRow.jsx` | `horizontal`, tažení hotových karet v oddílu pro dokončené |
| `apps/web/src/features/project/useProjectShortcuts.js`, `useTaskActions.js`, `rowDom.js` | ←/→, Alt+←/→, Alt+↑/↓ ve sloupci, `focusWhenRendered`, `neighbourColumnRow` |
| `apps/web/src/features/project/ViewOptionsMenu.jsx` | Rozvržení Seznam / Nástěnka |
| `apps/web/src/features/projects/NewProjectDialog.jsx` (+ `.module.css`), `ui/NameDialog.jsx` | výběr šablony v D1 |
| `apps/web/src/api/http.js`, `cache.js`, `format.js` | nové trasy, počty bez archivovaných oddílů, toast „Dokončeno“ |
