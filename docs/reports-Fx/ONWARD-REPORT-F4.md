# Onward — report z implementace F4

Verze 1.0 · 10. 12. 2026 · navazuje na [`FEATURES.md`](../FEATURES.md) (v1.4)

**F4** Hromadný výběr a hromadné akce.

## Rozhodnutí před implementací

| Otázka | Rozhodnutí |
|---|---|
| Tvar příkazu | Čtyři nové příkazy `task.completeMany`, `task.updateMany` (priorita a / nebo termín), `task.moveMany` a `task.deleteMany` se seznamem `ids`. Ne obecná „dávka“ libovolných příkazů: každý typ má vlastní trasu, popis čtení (TS14), text v seznamu odmítnutých změn (TS55) a smazání patří do koše. |
| Uvnitř příkazu | Pro každý vybraný úkol se spustí stejná funkce jako pro jeden úkol (`completeTask`, `updateTask`, `moveTask`, `deleteTask`). Invarianty I2–I5, I11, N16 i F2 tak platí beze změny. Změny se sloučí do jedné sady = jedna operace = jedno „Zpět“ a jeden požadavek z offline fronty. |
| Výběr s předkem i potomkem | Dokončení, přesun a smazání jednají jen na kořenech výběru. Úkol, jehož předek je také vybraný, jde se svým předkem (I2, I4) a samostatně se nezpracuje. Priorita a termín se nastaví každému vybranému úkolu. |
| Jeden projekt | Všechny vybrané úkoly musí ležet v jednom projektu (jinak 400 `VALIDATION`). Výběr žije na stránce projektu, koš i obnovení pak pracují s jedním projektem. Cíl přesunu může být v jiném projektu. |
| Limit | `MAX_BULK_TASKS` = 500 vybraných úkolů v jednom příkazu (podstromy se nepočítají, celý projekt má nejvýš `tasksPerProject`). Výběr nad limit web zkrátí a oznámí. |
| Pořadí | Přesun dá úkoly na konec cílového oddílu v pořadí řádků. Dokončení do oddílu pro dokončené (N16) zachová pořadí výběru. Úkol, který už je v cílovém oddílu na nejvyšší úrovni, zůstane na místě. Hotové úkoly hromadné dokončení přeskočí. |
| Koš | Hromadné smazání je jedna položka koše (druh `tasks`, název „Mléko a 2 další úkoly“). Obnovení vrátí každý kořen na jeho místo, nebo (chybí-li oddíl či rodič) na konec prvního aktivního oddílu v původním pořadí. |
| Výběr na webu | Ctrl / Cmd + klik přidá nebo odebere úkol, Shift + klik vybere rozsah. Klávesnice: Shift + ↑/↓, Shift + mezerník, Ctrl + A, Esc. Na dotyku „Vybrat“ v menu řádku (dlouhý stisk) nebo „Vybrat úkoly“ v menu projektu zapne režim výběru: klepnutí vybírá místo otevření detailu. |

## Chování

| Část | Chování | Co ověřuje regrese |
|---|---|---|
| Doména | `packages/domain/src/commands/bulk.js`: `completeTasks`, `updateTasks`, `moveTasks`, `deleteTasks`, `selectionRoots`. Kroky, které na sobě závisí (pořadí v cílovém oddílu, oddíl pro dokončené), vidí výsledek předchozích. Úprava polí a smazání oddělených podstromů běží nad původním stavem. Schéma odmítne prázdný výběr, opakované id a víc než 500 úkolů. | `test/bulk.test.js`: kořeny výběru, pořadí v oddílu pro dokončené i v cílovém oddílu, přesun s podstromem do jiného projektu, dokončení přetažením do oddílu pro dokončené, opakovaný úkol posune termín, odebrání termínu ukončí opakování, přeskočení nezměněných, archivovaný projekt a oddíl, koš a obnovení více kořenů (i do archivovaného oddílu bez rodiče). `test/reads.test.js` (TS14): všechny čtyři příkazy nad částí projektu dávají totéž co nad celým projektem pro výběry s potomky, hotovými, z více projektů, z archivu i s neexistujícím id; obnovení hromadně smazaných úkolů ve všech variantách. |
| API | `POST /api/tasks/bulk/complete`, `…/update`, `…/move`, `…/delete`. Rozsah transakce = projekty všech vybraných úkolů (jeden dotaz `distinct`) a u přesunu cílový projekt; co se z nich načte, určuje `commandReads`. Koš ukazuje u druhu `tasks` i společný oddíl. | `test/bulk.test.js`: „Zpět“ vrátí celou skupinu (dokončení, přesun), priorita a termín i pod-úkolům, smazání je jedna položka koše a obnoví se celé, opakovaný požadavek se stejným `Idempotency-Key` neprovede přesun podruhé (stejné `opId`, stejná revize), výběr z více projektů 400, cizí úkoly 404, prázdný a příliš dlouhý výběr 400. Kontrakt (TS18) pro všechny čtyři příkazy včetně oddílu pro dokončené a přesunu do jiného projektu. |
| Web: výběr | Stav výběru (`selection.js`) patří stránce projektu: s odchodem z ní a archivací zmizí, skryté řádky (sbalený oddíl, dokončené, smazané) z něj vypadnou. Strom má `aria-multiselectable`, vybraný řádek `aria-selected` a rámeček (význam i bez barev). Úkol otevřený v detailu má nově `aria-current` místo `aria-selected`. Skrytá oblast `role=status` oznamuje „Vybráno: 3 úkoly“ a „Výběr zrušen“. | `features/project/bulk.test.jsx`: Ctrl / Shift + klik bez otevření detailu, oznámení pro čtečky, obyčejný klik výběr zruší a otevře detail. |
| Web: akce | Lišta „Hromadné akce“ (`toolbar`) nad seznamem: Dokončit, Termín (Dnes / Zítra / Za týden / Bez termínu), Priorita, Přesunout… (D3 pro víc úkolů), Smazat, Vybrat vše, Zrušit výběr. Je-li vybráno víc úkolů a řádek s fokusem je mezi nimi, zkratky X / mezerník, Delete, 0–3, D a M jednají na celém výběru. Toast („Dokončeno: 3 úkoly“) nabízí „Zpět“ celé skupiny. Po dokončení, přesunu a smazání se výběr zruší, po změně termínu a priority zůstane. | Těla požadavků (jedna akce = jeden požadavek, `ids` v pořadí řádků), jen klávesnice (Shift + ↓, X, Zpět), Ctrl + A, Esc, Shift + mezerník, lišta (priorita, termín, přesun dialogem, smazání), režim výběru pro dotyk. `useCommand.test.jsx`: hromadné dokončení a přesun nesou místní dnešek (F2). |
| Koš na webu | Položka hromadného smazání: „Mléko a 2 další úkoly · Úkoly · Byt › Backlog · 3 úkoly a 1 pod-úkol“. | `TrashPage.test.jsx`. |

Pro nasazení není potřeba migrace ani změna konfigurace. Starší klienti nové trasy nevolají; změny ve frontě uložené před F4 se odešlou beze změny.

## Poznámky

- **Výkon:** dokončení s oddílem pro dokončené a přesun přepočítají stav po každém úkolu (kopie mapy úkolů a nové seřazení sourozenců). Na klientu s celým projektem trvá 500 vybraných úkolů z 5 000 asi 0,3 s; úprava polí a smazání asi 2 ms. Server načítá jen vybrané podstromy a sourozence cíle (TS14).
- **Výběr jen v projektu:** pohledy Dnes, Nadcházející a hledání hromadné akce nemají.
- **Tažení** přesouvá dál jeden úkol, i když je vybraných víc.
- **Hromadné znovuotevření** není: tlačítko Dokončit je vypnuté, když jsou všechny vybrané úkoly hotové.

## Ověření

- Doména: 359 testů ve 14 souborech, nově `bulk.test.js` (12 testů) a test hromadných akcí a obnovení z koše v `reads.test.js`.
- API s MongoDB: nový `bulk.test.js` (6 testů) a kontrakt pro všechny čtyři příkazy v `contract.test.js` (vlastní účet kvůli limitu čtení projektu TS47; pokrytí tabulky `COMMAND_HTTP` ověřuje samostatný test). Celá sada prošla po souborech: 291 testů ve 29 souborech, 1 přeskočený. Při běhu více souborů za sebou testovací kontejner MongoDB 8.0 spadl (`Exited (139)`, segfault `mongod`) a další soubory skončily `ECONNREFUSED`; každý soubor zvlášť prošel.
- Web: 336 testů ve 38 souborech, nově `bulk.test.jsx` (5 testů) a testy v `useCommand.test.jsx` a `TrashPage.test.jsx`.
- Playwright: nový `e2e/bulk.spec.js` (desktop: jen klávesnice se „Zpět“ a axe, myš s přesunem a košem, offline odeslání jedním požadavkem; mobil: režim výběru s axe). Dál prošly `flows`, `board`, `move-dialog`, `drag-indent`, `trash-offline`, `n24-n30`, `recurring` a `nice-to-haves` kromě testu CSV z Todoistu, který selhává i bez změn F4: od F2 je „every week“ platné pravidlo a test čeká upozornění.
- `npm run typecheck`, `eslint` a `prettier --check` změněných souborů bez chyb.

## Omezení

- Hromadné akce v pohledech napříč projekty, hromadné znovuotevření a tažení více úkolů nejsou součástí F4.
- Ostatní E2E soubory a projekt `pwa` se nespouštěly.
