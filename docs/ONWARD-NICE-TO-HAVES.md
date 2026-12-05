# Nice-to-haves (po MVP)

Verze 1.8 · 5. 12. 2026 · navazuje na *Fáze 4 — Nice-to-haves (po MVP)* v rámci `ONWARD-IMPLEMENTACNI-PLAN-MVP.md`

Seřazeno podle závislostí, jinak podle poměru přínos / náklad. Každá položka staví na hotovém MVP; N18 přidává do API nový kanál (SSE), ostatní jen příkazy a pole.

Číslování: N3 se nepoužívá (už od verze 1.1). Položky N4–N13 odpovídají N3–N12 v tabulce fáze 4 v `ONWARD-IMPLEMENTACNI-PLAN-MVP.md`. Položky od N14 v plánu nejsou (přidány ve verzi 1.8).

| # | Položka | Náklad | Poznámka k realizaci |
|---|---|---|---|
| N14 | Nástěnka, fáze 1: oddíly jako sloupce | M | Vize 3.3 · Pohledy („zobrazení tabule“). Bez změny domény: sloupec = oddíl, přesun = `task.move {sectionId, parentId: null, afterId}` (Zpět, offline fronta, `rev` beze změny). Volba rozvržení je atribut projektu `view: 'list' \| 'board'` na serveru, předvolba bez operace jako `section.collapse`; volba v menu „Zobrazení“ (`ViewOptionsMenu`). Karty = úkoly nejvyšší úrovně (`sectionRows(…, { topLevelOnly: true })`), pod-úkoly jako `n/m`. `ProjectDnd` s `indentable={false}`, sloupce řadí `horizontalListSortingStrategy`. Sbalený oddíl = úzký svislý pruh s názvem a počtem. Klávesnice: `←/→` sousední sloupec, `Alt+←/→` přesun karty do sousedního sloupce. Mobil: sloupec na šířku obrazovky (`scroll-snap`) + záložky oddílů. Předem rozdělit `ProjectPage.jsx` (622 ř.), aby se seznam a nástěnka lišily jen tělem stránky. |
| N15 | Šablony oddílů pro nový projekt | S | Vize 3.3 · Struktura a práce. D1 nabídne šablonu (např. Prázdný = „Úkoly“ · Kanban = Backlog · Tento týden · Hotovo); `project.create` místo jednoho `sectionId` přijme `sections: [{ id, name }]` (I1: aspoň jeden). Kanbanová šablona rovnou nastaví `view: 'board'` (N14) a po N16 i oddíl pro dokončené. Názvy oddílů v jazyce uživatele (jako `sectionName`, N8). |
| N16 | Nástěnka, fáze 2: oddíl pro dokončené a archivace oddílu | M | Vize 3.3 · Struktura a práce. Závisí na N14. Projekt dostane volitelné `doneSectionId`; `CompleteTask` úkolu nejvyšší úrovně ho přesune na začátek tohoto oddílu (jedna operace, jedno Zpět), přetažení karty do něj = dokončení. Rozhodnout: kam patří znovu otevřený úkol (zůstane, nebo se vrátí do původního oddílu – pak uložit `doneFromSectionId`). I4 platí beze změny. Archivace oddílu: oddíl zmizí z nástěnky i seznamu, jen pro čtení, obnovení z menu projektu; I1 počítá jen aktivní oddíly. |
| N17 | Paleta příkazů `Ctrl+K` | M | Princip „rychlost před funkcemi“. Jeden dialog: skok na projekt, oddíl (hledání jako v `MoveDialog`) a úkol (`/api/search`, N5) + akce (nový úkol, nový projekt, Dnes, Nadcházející, Koš, téma, jazyk). Zkratka `$mod+k` vedle `$mod+z` v `Shell.jsx` (funguje i při vypnutých jednoklávesových zkratkách). Offline jen projekty a oddíly z cache. |
| N18 | Živá synchronizace mezi zařízeními | M | Dnes se data obnoví jen po fokusu okna (`refetchOnWindowFocus`, architektura riziko 7). API přidá SSE `GET /api/events`: po potvrzení transakce v `runCommand`, `undo`, importu a obnovení z koše pošle vlastníkovi `{ projectIds, rev }`; klient invaliduje dotčené dotazy (`invalidateDerived` + projekt), vlastní změny pozná podle `opId` a ignoruje, s rozpracovanými mutacemi (offline fronta, N7) čeká. Jedna instance API: emitter v paměti; víc instancí: change streams (replica set `rs0` už běží). Ověřit, že `encode` v `Caddyfile` stream nebufferuje. Odvolání session (N11) musí spojení ukončit. |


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
