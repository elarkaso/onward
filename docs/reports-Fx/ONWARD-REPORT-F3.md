# Onward — report z implementace F3

Verze 1.0 · 10. 12. 2026 · navazuje na [`FEATURES.md`](../FEATURES.md) (v1.3)

**F3** Štítky a filtry napříč projekty.

## Rozhodnutí před implementací

| Otázka | Rozhodnutí |
|---|---|
| Tvar štítku | Jedno slovo z písmen, číslic, `_` a `-`, nejvýš 40 znaků. Ukládá se malými písmeny v NFC a bez `@`, takže „Práce“, „práce“ a „@PRÁCE“ jsou jeden štítek a filtr je prostá shoda v indexu. Velikost písmen ze zadání se nezachová. |
| Uložení | Pole `labels` na úkolu (názvy abecedně, bez duplicit, nejvýš 10). Úkol bez štítků pole nemá. Samostatná kolekce štítků není: seznam štítků účtu skládá API z úkolů, takže nevznikne štítek bez úkolů ani rozjetá evidence. |
| Kvóta (TS6) | `labels` = různé štítky účtu: instance 1 000 (`QUOTA_LABELS`), Free 50. Kontroluje se jen u změny, která úkolu přidá štítek, který předtím neměl, a počítá ji databáze (`distinct` nad indexem). Počítadlo v `users.usage` se nevede, přejmenování by ho muselo přepočítat. |
| Přejmenování a smazání | Nové příkazy `label.rename` a `label.delete` mění všechny úkoly se štítkem jednou operací (jedno „Zpět“). Přejmenování na existující štítek je sloučí. Jedna změna smí dotknout nejvýš 5 000 úkolů (jako kvóta úkolů v projektu), jinak 403 `QUOTA_EXCEEDED` s `labelTasks`. Limit se ověří počtem v databázi dřív, než se úkoly načtou. |
| Archiv | Přejmenování a smazání štítku mění i úkoly v archivovaných projektech a oddílech. Štítek je údaj účtu, ne obsah projektu; jinak by v archivu zůstal a hledání by ho dál nabízelo. Je to výslovná výjimka z I5 a I10, ostatní změny úkolů v archivu dál neprojdou. |
| Pohled štítku | Otevřené úkoly všech úrovní se štítkem z aktivních projektů a oddílů, v pořadí projektu, oddílu a úkolu, nejvýš 500 (jako „Bez termínu“). Počet `open` v seznamu štítků počítá stejnou množinu. |
| Filtry hledání | Štítek, priorita a termín (`overdue` = po termínu, `today` = dnes, `week` = dnes a dalších 6 dní, `none` = bez termínu). Den určuje místní dnešek klienta. Filtry jsou součástí dotazu do databáze stejně jako N24, takže platí pro `total` i výběr 50 nejlepších z TS42. S filtrem jde hledat i bez slov. |
| Offline | Štítky úkolu (rychlé zadání, detail) jdou přes frontu příkazů projektu a fungují offline. Přejmenování a smazání štítku mění úkoly v mnoha projektech najednou, proto jsou jen online a jdou přímo přes API. |

## Chování

| Část | Chování | Co ověřuje regrese |
|---|---|---|
| Doména | `packages/domain/src/labels.js`: `LABEL_LIMITS`, `normalizeLabel`, `labelSchema`, `labelsSchema`, `splitLabels`, `cleanLabels`, `SEARCH_DUE_FILTERS`. `task.create` a `task.update` přijímají `labels`, prázdný seznam pole odebere. Kopie úkolu (N29) štítky přenese. `label.rename` a `label.delete` (`commands/labels.js`) čtou jen úkoly se štítkem (`commandReads`: nový druh `labels`). | Normalizace a odmítnuté tvary, limit 10, kopie podstromu, sloučení, změna i v archivu. TS14: výsledek nad částí stavu = nad celým stavem i pro štítkové příkazy. |
| Rychlé zadání | `@štítek` se pozná kdekoli v názvu jako samostatné slovo („Koupit @nákup mléko zítra“), ne v e-mailu („jan@firma.cz“). Termín, priorita a opakování se dál hledají na konci zbytku. Název ze samých štítků zůstane názvem. Nápověda pod polem ukáže rozpoznané štítky. | Kombinace s termínem a prioritou, duplicity, štítky nad limit zůstanou v názvu, nerozpoznané tvary. |
| API | `GET /api/labels` (název, `open`, `total`), `GET /api/views/label?name=`, `PATCH /api/labels/:name` `{newName}`, `DELETE /api/labels/:name`, `GET /api/search` s `label`, `priority`, `due` a `today`. `GET /api/auth/plan` vrací kvótu a čerpání `labels`. Nový index `tasks {ownerId, labels, done}`. | Kontrakt (TS18) pro oba nové příkazy. Izolace vlastníků (seznam, pohled, přejmenování cizího štítku nic nezmění). Přejmenování ve třech projektech včetně archivu a „Zpět“. Limit 5 000 úkolů. Kvóta při novém štítku, přejmenování pod kvótou projde. Filtry jednotlivě i kombinované, prázdný dotaz s filtrem. Filtr nad 1 120 shodami: 600 silnějších shod bez štítku nevytlačí 50 slabších se štítkem a `total` je přesný. Pohled štítku nad 500 úkoly má `truncated`. |
| Export a import | JSON a záloha JSONL přenesou pole `labels`. CSV zapíše štítky jako Todoist na konec `CONTENT` („Mléko @doma @nákup“) a import je odtud vyjme (i z Todoistu); čte i sloupec `LABELS` (štítky oddělené čárkou nebo mezerou). Štítky se vyjmou před zkrácením názvu na 500 znaků. Neplatný štítek je upozornění `LABEL_IGNORED`, víc než 10 `LABELS_TRUNCATED`; úkol se naimportuje vždy. Záloha JSONL s neplatným štítkem nebo nad kvótou se odmítne celá. | Přenos JSON, JSONL i CSV do jiného účtu. Todoist CSV, sloupec `LABELS`, dlouhý název, neplatné štítky. JSONL nad kvótou nic nezapíše. |
| Web: úkoly | Chipy štítků s odkazem na pohled štítku v řádku projektu, na kartě nástěnky a v řádcích pohledů a hledání. V detailu úkolu skupina „Štítky“: chipy s tlačítkem „Odebrat“, pole s návrhy štítků účtu (Enter nebo čárka přidá, neplatný štítek hlášku). Archivovaný úkol štítky jen ukazuje. | Těla `task.create` (rychlé zadání) a `task.update` (přidání, odebrání, neplatný vstup, limit), axe s otevřeným editorem. |
| Web: stránky | „Štítky“ v navigaci (`/stitky`): seznam s počty, přejmenování (při shodě s existujícím štítkem „Sloučit“) a smazání s potvrzením, toast se „Zpět“. Pohled štítku `/stitky/:name`. Offline jsou přejmenování a smazání vypnuté s vysvětlením. Cache pohledů přesune úkol do pohledu štítku a z něj hned po změně štítků. | Seznam, pohled a prázdný stav, volání přejmenování a smazání, obnovení dat, axe stránky Štítky i pohledu štítku. |
| Web: hledání a paleta | Hledání má výběr štítku, priority a termínu vedle „Jen otevřené“; filtry jsou v URL (`/hledat?label=…&priority=…&due=…`) a s filtrem se hledá i bez textu. Paleta `Ctrl+K` nabízí stránku Štítky a každý štítek („Štítek: nákup“). | Parametry dotazu, prázdný dotaz s filtrem, položky palety. |

Pro nasazení není potřeba migrace. Index `{ownerId, labels, done}` vytvoří API při startu (`ensureIndexes`). Úkoly z doby před F3 pole `labels` nemají a chovají se jako dřív. Nová volitelná proměnná `QUOTA_LABELS` je v `.env.example` a `compose.yaml`.

## Poznámky

- **Štítky v názvu při importu CSV:** slovo `@něco` v názvu se při importu CSV stane štítkem. Je to formát Todoistu. Úkol, který měl v názvu `@kolega` jako text, ho po exportu a importu CSV dostane jako štítek. Název ze samých štítků zůstane beze změny. JSON a JSONL tímto netrpí.
- **Koš:** smazaný úkol si v koši drží štítky z okamžiku smazání. Přejmenování štítku ho nezmění, obnovení vrátí původní štítek (a podléhá kvótě).
- **Kvóta a „Zpět“:** „Zpět“ kvótu štítků nekontroluje, stejně jako jiné kvóty dokumentů. Vrátí jen stav z doby před poslední operací.
- **Seznam štítků** se počítá agregací přes úkoly se štítky (nejvýš kvóta `tasks`), s časovým limitem čtení z TS47.

## Ověření

- Doména: 366 testů ve 14 souborech, nově `labels.test.js` (normalizace, příkazy, přenos), štítky v `quick-add.test.js` a TS14 `reads.test.js`. Upraven pomocník testů rychlého zadání (nové pole `labels`) a jeden test F2.
- API s MongoDB: nový `labels.test.js` (9 testů), štítkové kroky v kontraktu (`contract.test.js`), `QUOTA_LABELS` v `config.test.js`, čerpání `labels` v `plans.test.js`. Celá sada prošla ve čtyřech dávkách a `backup.test.js` zvlášť: 293 testů ve 29 souborech, 1 přeskočený. Při běhu celé sady najednou testovací MongoDB přestala přijímat spojení (`ECONNREFUSED`) a padaly i nesouvisející soubory; po rozdělení do dávek prošly všechny.
- Web: 366 testů ve 39 souborech, nově `features/labels/labels.test.jsx` a `labelPages.test.jsx`, upravené testy přidání úkolu, pohledů, palety, cache pohledů, chyb, účtu a navigace.
- Playwright (desktop): nový `labels.spec.js` (rychlé zadání, editor v detailu, pohled štítku, hledání s filtrem bez textu, paleta, přejmenování se „Zpět“, axe tří obrazovek). Dál prošly `quick-add`, `recurring`, `views-search`, `command-palette`, `flows`, `views-offline`, `plans`, `board` a `n24-n30`.
- `npm run typecheck`, `eslint .` a `prettier --check` změněných souborů bez chyb.

## Omezení

- Barvy štítků, hierarchie štítků a uložené filtry (pohled s více podmínkami) nejsou součástí F3.
- Filtr hledání bere jeden štítek a jednu prioritu, ne jejich kombinace („práce NEBO doma“).
- Mobilní projekt Playwrightu a ostatní E2E soubory se nespouštěly.
