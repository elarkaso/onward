# Onward — report z implementace F2

Verze 1.0 · 8. 12. 2026 · navazuje na [`FEATURES.md`](../FEATURES.md) (v1.3)

**F2** Opakované úkoly.

## Rozhodnutí před implementací

| Otázka | Rozhodnutí |
|---|---|
| Pravidla | Denně a každých N dní (až 365), týdně ve vybrané dny a každý N-tý týden (až 52), měsíčně a každý N-tý měsíc (až 12). Počítá se od termínu, nebo od dne dokončení. |
| Termín | Opakovaný úkol má vždy termín (nový invariant I11). Pravidlo bez termínu API odmítne (400 `VALIDATION`). Odebrání termínu opakování ukončí. Web při nastavení opakování úkolu bez termínu pošle i dnešní termín. |
| Pod-úkoly | Dokončení výskytu znovu otevře všechny hotové pod-úkoly. Slouží jako kontrolní seznam každého výskytu. |
| Dokončení po termínu | Při počítání od termínu se zmeškané výskyty přeskočí. Nový termín je vždy první výskyt po dni dokončení. |
| Den v měsíci, který kratší měsíc nemá | Použije se poslední den měsíce. Pravidlo si pamatuje původní den (`monthDay`), takže 31. 1. → 28. 2. → 31. 3. |
| Přetažení do oddílu pro dokončené (N16) | Splní výskyt stejně jako dokončení. Úkol zůstane ve svém oddílu. |
| „Dnes“ | Den dokončení posílá klient jako `today` (místní datum zařízení) v `task.complete` a `task.move`. Server bez něj použije datum UTC okamžiku zpracování (změny uložené starším klientem). |

## Chování

| Část | Chování | Co ověřuje regrese |
|---|---|---|
| Doména | `packages/domain/src/repeat.js`: schéma pravidla, `nextDue`, `firstDue`, `normalizeRepeat`, zápis slovy (`parseRepeat`, `formatRepeat`). `task.create` a `task.update` mají `repeat`. `completeTask` otevřeného úkolu s pravidlem posune termín, nechá úkol otevřený a otevře pod-úkoly; je to jedna operace, takže „Zpět“ vrátí všechno. Pravidlo se kopíruje i při duplikaci (N29). Pravidlo bez dnů v týdnu nebo dne v měsíci se doplní z termínu. Změna termínu u měsíčního pravidla přenese den v měsíci. | Posun termínu denně, po N dnech, ve vybrané dny i každý druhý týden, přes konec roku, konec měsíce, přestupný rok a přechod letního času. Počítání od dokončení, přeskočené zmeškané výskyty, I11, limity intervalu, oddíl pro dokončené, duplikace. |
| Rychlé zadání | Na konci názvu rozpozná třeba „každý pátek“, „každé pondělí a čtvrtek“, „denně“, „obden“, „každé 3 dny“, „každý druhý týden“, „pracovní dny“, „každý měsíc“, „… po dokončení“, „every day“, „every friday“ nebo „every! 2 weeks“. Bez data dostane úkol termín prvního výskytu (dnes nebo později). Opakování jde kombinovat s termínem i prioritou. Nápověda pod polem ukáže rozpoznané pravidlo. | Fráze cs i en, odmítnuté fráze, kombinace s prioritou a datem, samotné pravidlo bez názvu zůstane názvem. |
| Export a import | JSON a záloha JSONL přenesou pole `repeat`. CSV má nový sloupec `REPEAT` (např. `every 2 weeks on mon, fri`, `every! month on day 31`); `DATE` dál nese další termín. Import CSV z Todoistu přečte pravidlo i ze sloupce `DATE` („every monday“) a termín počítá od dneška uživatele (`today` v těle importu). Neplatné pravidlo v JSON nebo CSV je upozornění `REPEAT_IGNORED` a úkol se naimportuje bez opakování. Záloha JSONL s pravidlem bez termínu se odmítne celá. | Přenos JSON, JSONL i CSV do jiného účtu. Todoist CSV, neplatné pravidlo a pravidlo bez data. |
| API | Trasy beze změny: tělo `POST /api/tasks/:id/complete` a `…/move` přijímá `today`, `POST /api/tasks` a `PATCH /api/tasks/:id` přijímají `repeat`. Pohledy Dnes a Nadcházející vracejí pravidlo s úkolem. | Kontrakt (požadavek z `COMMAND_HTTP` = doménový příkaz) pro všechny kroky opakovaného úkolu. „Zpět“ vrátí termín i hotový pod-úkol. Zopakované odeslání se stejným klíčem (offline fronta) termín neposune podruhé. Úkol po dokončení zmizí z Dnes a objeví se v Nadcházejících. |
| Web: detail úkolu | Skupina „Opakování“ pod termínem: Žádné / Denně / Týdně / Měsíčně, interval, dny v týdnu, „Počítat od termínu / od dokončení“ a souhrn („Každý týden v po a čt“). Archivovaný úkol ukazuje jen souhrn. | Těla `task.update` (nastavení, změna dnů, od dokončení, zrušení, úkol bez termínu), kontrola axe s otevřeným editorem. |
| Web: řádky a dokončení | Řádek v projektu, karta nástěnky i řádek v Dnes a Nadcházejících mají štítek opakování se souhrnem (i pro čtečky). Zaškrtnutí opakovaného úkolu nechá políčko prázdné. Toast oznámí „Další termín: pá 11. 12.“ s „Zpět“. Stejný toast ukáže i přesun, který splní výskyt. | Řádek v projektu i v Dnes, „Zpět“, offline: změna ve frontě nese den, kdy ji uživatel udělal, i když hodiny zařízení mezitím přejdou na další den. |

Pro nasazení není potřeba migrace ani změna konfigurace. Úkoly z doby před F2 pole `repeat` nemají a chovají se jako dřív.

## Poznámky

- **Datum výskytu na klientu:** `runCommand` (`apps/web/src/api/useCommand.js`) doplní `today` do `task.complete` a `task.move` na jednom místě. Optimistická změna i server proto spočítají stejný termín.
- **Zpětná kompatibilita fronty:** změny uložené ve frontě starším klientem `today` nemají. Server pak počítá s datem UTC; rozdíl je nejvýš jeden den kolem půlnoci.
- **Dokončené výskyty se neevidují:** úkol zůstává otevřený a `doneAt` se nemění. Přehled dokončené práce (F8) bude potřebovat vlastní záznam výskytů.
- **Dnes a Nadcházející** ukazují jen další výskyt, ne všechny budoucí.

## Ověření

- Doména: 346 testů ve 14 souborech, nově `repeat.test.js` (výpočty, fráze, příkazy, export a import). Upraveny testy rychlého zadání (nové pole `repeat`) a Todoist CSV („every day“ je teď pravidlo).
- API s MongoDB: nový `repeat.test.js` (7 testů) a kontrakt pro opakovaný úkol v `contract.test.js`. Celá sada prošla ve dvou dávkách (`--maxWorkers=2`): 283 testů ve 28 souborech, 1 přeskočený. Běh souběžně s Playwrightem shodil testovací MongoDB (`ECONNREFUSED`), stejně jako u F1.
- Web: 330 testů, nově `recurring.test.jsx` a testy v `useCommand`, pohledech, offline pohledech, přenosu a překladech.
- Playwright (desktop): nový `recurring.spec.js` (rychlé zadání, štítek, dokončení se „Zpět“, editor v detailu, axe). Dál prošly `quick-add`, `flows`, `board`, `views-search`, `views-offline`, `trash-offline` a `plans` (24 scénářů).
- `npm run typecheck`, `eslint .` a `prettier --check` změněných souborů bez chyb.

## Omezení

- Roční opakování, n-tý den v týdnu v měsíci („první pondělí“) a konec opakování (datum nebo počet) nejsou součástí F2.
- Mobilní projekt Playwrightu a ostatní E2E soubory se nespouštěly.
