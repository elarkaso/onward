# Onward — report z implementace TS11–TS15

Verze 1.0 · 6. 12. 2026 · navazuje na `docs/TECHDEBT-AND-SECURITY.md` (v1.3), reporty `ONWARD-REPORT-TS1-TS5.md`, `ONWARD-REPORT-TS6-TS10.md` a reporty N1–N16 (`docs/reports-Nx/`)

Stejný styl jako předchozí reporty: nejdřív „proč“, potom „jak“ na skutečném kódu. TS11 a TS12 jsou bezpečnostní rizika (B), TS13–TS15 technický dluh (D). Kde položka nechávala rozhodnutí otevřené, kapitola ho uvádí i s důvodem. Postup aktualizace existující instance je v kap. 8. Při ověřování TS12 se ukázala nová chyba ze služby `mongo` (TS8); v seznamu je jako TS21 (kap. 9).

## 1. Shrnutí

| Položka | Co projekt / uživatel dostal |
|---|---|
| **TS11** CSV injection | Export CSV předsadí `'` každé buňce s textem uživatele, která začíná `=`, `+`, `-`, `@`, tabulátorem nebo CR. Excel ani LibreOffice z ní vzorec neudělají. Import ten apostrof zase odebere, takže export → import název ani poznámku nezmění. |
| **TS12** Auditní logy | Přihlášení, neúspěšné přihlášení, registrace, 429, změna hesla, odhlášení zařízení, smazání účtu, odvolaná cookie a požadavek z cizího webu mají v logu vlastní řádek s polem `event`. E-mail je v logu jen jako pseudonym (HMAC). Docker logy rotuje (5 × 10 MB na službu). Skript `ops/monitor/check.sh` z cronu hostitele hlásí restarty, zastavené kontejnery a `unhealthy`. |
| **TS13** Před-obraz nad 16 MB | Smazání projektu nad limitem dokumentu MongoDB projde, „Zpět“ i obnovení z koše ho vrátí. Velký před-obraz je rozdělený v kolekci `opChunks`. Smazání nese popis položky koše, takže seznam koše před-obraz vůbec nečte. |
| **TS14** Příkaz nečte celý projekt | Příkaz načte jen úkoly, které čte: úkol, podstrom, předky a sourozence (ty jen s poli pro pořadí). V projektu s 5 000 úkoly trvá úprava úkolu 4 ms místo 104 ms, dokončení a znovuotevření 29 ms místo 200 ms. Pohledy a hledání nepřenášejí z databáze poznámky. Pole `ancestors` ani migrace dat potřeba nebyly. |
| **TS15** Verze Node | `.nvmrc` (24) je jediný zdroj verze pro CI. Krok v `checks` selže, když Dockerfile staví na jiné hlavní verzi. |

| Kontrola | Výsledek |
|---|---|
| Unit testy domény | 270/270 (9 nových: TS11 2, TS14 7) |
| Integrační testy API (skutečná MongoDB s přihlášením) | 138/138 (6 nových: TS12 2, TS13 2, TS14 2) |
| Komponentové testy FE | 144/144 (beze změny) |
| E2E v prohlížeči | 38/38 (beze změny; koš, hledání a pohledy jdou přes upravené API) |
| Totéž na Node 24.23.0 (verze z `.nvmrc`) | doména 270/270, API 138/138, FE 144/144 |
| ESLint, `prettier --check .`, build webu | čisté |
| actionlint, shellcheck (`ops/monitor/check.sh`), `docker compose config` | bez nálezů |
| Ručně | `ops/monitor/check.sh` proti běžícímu stacku, ping na lokální HTTP server (kap. 3.3); měření TS14 (kap. 5.6) |

## 2. TS11 — vkládání vzorců do CSV

```js
// packages/domain/src/transfer/csv.js
const FORMULA_START = /^'*[=+\-@\t\r]/;
export const escapeFormula = (text) => (FORMULA_START.test(text) ? `'${text}` : text);
export const unescapeFormula = (text) =>
  text.startsWith("'") && FORMULA_START.test(text) ? text.slice(1) : text;
```

- **Export** (`projectToCsv`): název a poznámka úkolu a název oddílu. Ostatní sloupce (typ, priorita, hloubka, datum, `TRUE`/`FALSE`) vyrábí aplikace a znak vzorce v nich být nemůže.
- **Import** (`planFromCsv`): stejné tři hodnoty (i řádky `TYPE=note`) projdou `unescapeFormula` dřív, než se ořežou na délkové limity.
- **Rozhodnutí o zpětné cestě:** apostrofy už na začátku hodnoty se počítají do pravidla. `'=x` se exportuje jako `''=x` a importuje zpět jako `'=x`, takže převod je pro každou hodnotu jednoznačný. Apostrof před obyčejným textem (`'jen apostrof`) zůstává beze změny tam i zpátky.
- Apostrof se odebírá u každého importovaného CSV, nejen u souborů z Onwardu. Excel apostrof jako „text, ne vzorec“ chápe stejně, takže soubor z tabulky dopadne tak, jak ho uživatel viděl.

| Hodnota v Onwardu | Buňka v CSV | Po importu |
|---|---|---|
| `=HYPERLINK("https://evil.example","Klikni")` | `'=HYPERLINK(…)` | původní hodnota |
| `+420 777 123 456`, `-5 °C`, `@kolega` | `'+420 …`, `'-5 °C`, `'@kolega` | původní hodnota |
| poznámka `- odrážka` | `'- odrážka` | `- odrážka` |
| `'=už s apostrofem` | `''=už s apostrofem` | `'=už s apostrofem` |
| `Obyčejný úkol`, `'jen apostrof` | beze změny | beze změny |

## 3. TS12 — auditní logy, rotace a hlídání restartů

### 3.1 Události

`audit(request, event, fields)` (`apps/api/src/http/audit.js`) zapíše řádek do logu požadavku. Řádek má `event`, `ip`, `reqId` (spojí ho s přístupovým logem) a `userId`, je-li znám.

| `event` | Úroveň | Kdy | Pole navíc |
|---|---|---|---|
| `auth.login` | info | přihlášení | `userId`, `browser`, `os` |
| `auth.login_failed` | warn | neznámý e-mail nebo špatné heslo | `reason` (`unknown_email` / `wrong_password`), `emailHash`, `userId` u existujícího účtu |
| `auth.register` | info | registrace | `userId` |
| `auth.register_failed` | warn | zavřená registrace, špatný kód pozvánky, obsazený e-mail | `reason`, `emailHash` u obsazeného e-mailu |
| `auth.logout` | info | odhlášení | `userId` |
| `auth.password_check_failed` | warn | špatné heslo přihlášeného uživatele (změna hesla, smazání účtu: může jít o ukradenou cookie) | `action` |
| `auth.password_changed` | info | změna hesla | `revokedSessions` |
| `auth.sessions_revoked` | info | odhlášení jednoho zařízení, „Odhlásit ostatní zařízení“ | `revokedSessions`, `current` |
| `auth.account_deleted` | info | smazání účtu | |
| `auth.session_rejected` | warn | cookie odvolaného přihlášení (kopie po odhlášení, odhlášené zařízení) | `reason` (`revoked` / `legacy_revoked`) |
| `rate_limited` | warn | první 429 v okně pro daný klíč | `limit` (`login`, `login_client`, `register`, `user`, `password`, `search`, `import`) |
| `security.cross_site` | warn | 403 `CROSS_SITE` (TS9) | `site` nebo `origin` (nejvýš 200 znaků) |

```sh
docker compose logs api | grep '"event":"auth.login_failed"'
```

- **Pseudonym e-mailu.** `emailHash` = prvních 16 hex znaků HMAC-SHA256. Klíč je odvozený z klíče cookie (HKDF, `info` = `onward audit email`). Pokusy o stejný účet jde spojit (velikost písmen nehraje roli), adresu z logu zjistit nejde. Prostý SHA-256 by šel zvrátit slovníkem e-mailů. Po rotaci klíče cookie (TS7) se pseudonymy změní; pro spojení pokusů v řádu minut a hodin to nevadí.
- **429 bez záplavy logu.** `attemptLimiter` dostal název limitu a chyba nese `firstOverLimit`. Do logu jde jen první odmítnutí v okně pro každý klíč. Útočník, který buší do přihlášení, vytvoří jeden řádek za 15 minut na klíč, ne řádek za každý požadavek.
- Hesla, kódy pozvánek ani id přihlášení se nelogují. Test projde celý log a ověří, že v něm e-mail ani heslo nejsou.

### 3.2 Rotace logů

```yaml
# compose.yaml
x-logging: &logging
  driver: json-file
  options:
    max-size: 10m
    max-file: '5'
```

Všechny čtyři služby mají `logging: *logging`, tedy nejvýš 50 MB logů na službu. `docker compose logs` čte i rotované soubory. Změna platí po novém vytvoření kontejnerů (`docker compose up -d`, kap. 8).

### 3.3 Hlídání restartů

`restart: unless-stopped` spadlou službu tiše spustí znovu. Výsledek je vidět až ve chvíli, kdy aplikace nefunguje. `ops/monitor/check.sh` běží na hostiteli z cronu a pro každý kontejner stacku (`docker compose ps --all`) hlásí:

- restart od minulého běhu (`RestartCount`, minulý stav v `MONITOR_STATE`, výchozí `~/.local/state/onward-monitor`); kontejner, který vidí poprvé, ohlásí, pokud už restartoval,
- kontejner, který neběží (`exited`, `restarting`, …),
- běžící kontejner s healthcheckem `unhealthy`.

```sh
# crontab -e na serveru
*/5 * * * * cd /srv/onward && MONITOR_PING_URL=https://hc-ping.com/<uuid> ops/monitor/check.sh
```

Výpis jde na stdout, takže ho cron pošle e-mailem. S `MONITOR_PING_URL` skript pošle `<url>` (v pořádku) nebo `<url>/fail` s popisem v těle, jako ping zálohy (TS5). Když skript neběží vůbec, ohlásí to monitoring sám (chybějící ping). Konec: 0 v pořádku, 1 problém, 2 Docker nedostupný.

**Rozhodnutí:** skript na hostiteli, ne služba v compose. Služba by k tomu potřebovala `docker.sock`, a tedy práva roota nad celým hostitelem.

Ověřeno proti vývojovému stacku: skript hned při prvním běhu našel MongoDB s 43 restarty („stav restarting“). Po úpravě uloženého stavu hlásil „3× restart od minulé kontroly“. Ping na lokální HTTP server dostal `POST /…/fail` s výpisem. Příčina restartů je nová položka TS21 (kap. 9).

## 4. TS13 — před-obraz nad limitem dokumentu

### 4.1 Popis položky koše

`recordOperation` u smazání (`task.delete`, `section.delete`, `project.delete`) uloží do operace `trash: { kind, title, counts, projectId, sectionId }` (`trashSummary` = `describeDeleted` nad před-obrazem). `GET /api/trash` čte operace s projekcí `{ before: 0 }`. Seznam 500 položek tak nepřenáší z databáze stovky MB.

Smazání z doby před TS13 popis nemají. Pro ně se před-obraz načte zvlášť a popis se spočítá jako dřív. Takové operace vyprší nejpozději 30 dní po nasazení, potom jde větev odstranit (komentář v `routes/trash.js`).

### 4.2 Kolekce `opChunks`

| Před-obraz (BSON) | Uložení |
|---|---|
| do 8 MiB | v operaci jako dřív (`before: [...]`) |
| nad 8 MiB | operace `before: []`, `beforeChunks: n`; části po nejvýš 4 MiB v `opChunks` |

```json
{ "_id": "<opId>:0", "opId": "…", "ownerId": "…", "index": 0, "before": [ … ], "expiresAt": { "$date": "…" } }
```

- Části vznikají ve stejné transakci jako operace. Id části jde spočítat z id operace, takže čtení (`loadBefore`) i mazání jde přes `_id` bez dalšího indexu.
- TTL index `opChunks {expiresAt}`. Části vyprší o hodinu později než jejich operace: TTL monitor maže po dávkách a operace bez částí nesmí existovat ani chvíli, jinak by „Zpět“ skončilo chybou.
- **Čtení:** „Zpět“ (`undo.js`) a obnovení z koše (`routes/trash.js`) skládají před-obraz přes `loadBefore`.
- **Trvalé smazání z koše** označí operace (`purgedAt`) a potom smaže části jen u operací, které označil právě tento požadavek. Položku mezitím obnovenou na jiném zařízení nechá být. Kdyby požadavek mezi oběma kroky spadl, části smaže TTL.
- **Smazání účtu** maže i `opChunks` (seznam kolekcí v `routes/auth.js`).

Hranice 8 MiB nechává operaci dost místa pod 16 MiB; 4 MiB na část unese i největší jednotlivý dokument (úkol s poznámkou ~60 kB) s velkou rezervou.

## 5. TS14 — příkaz načte jen to, co čte

### 5.1 Co příkaz čte

Popis je v doméně vedle příkazů (`packages/domain/src/commands/reads.js`), protože jen doména ví, co který příkaz potřebuje. Projekty vybírá jako dřív server (`resolveScope`).

| Příkaz | Oddíly | Úkoly |
|---|---|---|
| `project.create`, `rename`, `view`, `move`, `archive`, `restore` | ne | žádné |
| `project.doneSection`, `section.create`, `rename`, `move`, `collapse`, `archive`, `restore` | ano | žádné |
| `project.delete` | ano | všechny |
| `section.delete` | ano | všechny v oddílu |
| `task.update` | ano | úkol |
| `task.delete` | ano | podstrom |
| `task.create` | ano | id nového úkolu (idempotence), rodič s předky, sourozenci v cílovém místě |
| `task.complete` | ano | podstrom; úkol nejvyšší úrovně v projektu s oddílem pro dokončené i úkoly nejvyšší úrovně toho oddílu (N16) |
| `task.reopen` | ano | podstrom, předci; hotový úkol z oddílu pro dokončené i úkoly nejvyšší úrovně oddílu, kam se vrací |
| `task.move` | ano | podstrom, nový rodič s předky, sourozenci v cíli |
| `trash.restore` | ano | smazané úkoly (zda už existují); u úkolu i rodič s předky a sourozenci v místě návratu (`restorePlace`) |

Oddíly se načítají celé, je jich v projektu málo a příkazy je potřebují (`sectionsOf`, I1, N16).

### 5.2 Načtení (`loadCommandState`)

1. Projekty podle rozsahu, oddíly dotčených projektů (je-li třeba).
2. Vyjmenované úkoly: `ids`, kořeny `subtrees` a `paths` (jeden dotaz `_id $in`).
3. **Kostra oddílu:** `{ _id, parentId }` všech úkolů oddílů, ve kterých kořeny leží (jeden dotaz přes nový index `tasks {ownerId, sectionId, parentId}`). Z ní se v paměti spočítají id potomků a předků a ty se načtou celé. Podstrom i předci leží podle I2 a I3 v oddílu svého úkolu.
4. **Sourozenci** (`groups`) jen s poli `_id`, `projectId`, `sectionId`, `parentId`, `rank` (`SIBLING_FIELDS`). Příkazy z nich čtou jen pořadí (`siblingsOf`, `rankAfter`).

Každý dotaz filtruje `ownerId` a dotčené projekty. Stav je tak vždy podmnožinou stavu celých projektů a cizí data se do něj nedostanou (I8).

**Rozhodnutí: kostra místo pole `ancestors`.** Položka i architektura navrhovaly pole `ancestors` a dotazy na podstrom. To by znamenalo měnit dokument každého úkolu v podstromu při každém přesunu, převést existující data (migrace bez evidence, TS19) a tvar dokumentů na klientu i v exportu. Kostra oddílu stojí jeden indexovaný dotaz na malé dokumenty (bez názvů a poznámek). `$graphLookup` se nepoužil: nalezené dokumenty skládá do pole uvnitř jednoho dokumentu, takže velký podstrom by narazil na limit 16 MiB, a projekci nemá.

### 5.3 Pojistky

- **Sourozenec načtený jen kvůli pořadí se nesmí změnit ani smazat.** Zapsal by se neúplný dokument nebo neúplný před-obraz. `assertLoadedFully` (run-command.js) takový příkaz zastaví chybou 500 dřív, než se cokoli zapíše.
- **Stejný výsledek jako nad celým projektem.** `packages/domain/test/reads.test.js` spustí všechny příkazy nad světem se třemi projekty (vnořené úkoly, oddíl pro dokončené, archivovaný oddíl i projekt) dvakrát: nad celým stavem a nad referenčním výběrem podle `commandReads` (sourozenci jen s `SIBLING_FIELDS`). Porovná změny nebo kód chyby pro tisíce vstupů: každý úkol do každého oddílu pod každého rodiče, založení všude, obnovení z koše, když se rodič mezitím dokončil, přesunul nebo zmizel, a další. Kontrolně vynechané `paths` u `task.create` nebo skupina u `task.complete` test shodí.
- `apps/api/test/command-state.test.js` dělá totéž s dotazy do MongoDB (`loadCommandState` proti `loadProjectState`) a ověří, že `task.update` načte jen jeden úkol a že sourozenci nemají jiná pole.
- Souběh se nemění: každý zapisující příkaz dál zvyšuje `rev` dotčených projektů, takže dvě transakce nad stejným projektem kolidují a jedna se zopakuje nad čerstvými daty.

### 5.4 Kvóta úkolů v projektu

`assertProjectTaskQuota` dřív počítala úkoly projektu ze stavu příkazu. Ten teď celý projekt nemá. Kvótu proto počítá databáze po zápisu ve stejné transakci (`countDocuments` s `limit` = kvóta + 1, jen pro projekty, do kterých úkoly přibývají). Překročení dál zruší celou transakci. Testy kvót (`quotas.test.js`) prošly beze změny.

### 5.5 Pohledy a hledání

Regulární výraz hledání vyhodnocuje MongoDB, ne vlákno Node. Do API ale dřív šlo až 500 nalezených úkolů i s poznámkami (až ~30 MB), přitom výsledek potřebuje poznámku jen u 50 zobrazených. Teď:

- „Dnes“, „Nadcházející“ i hledání čtou úkoly agregací končící `WITHOUT_NOTE` (`hasNote` místo poznámky, `read-models/task-context.js`).
- Hledání dočte poznámky jen zobrazených výsledků s poznámkou (úryvek kolem shody).

### 5.6 Měření

Projekt s 4 990 úkoly nejvyšší úrovně v jednom oddílu, každý s poznámkou 5 000 znaků `ž` (~10 kB). Průměr z 20 požadavků (založení z 5) přes `app.inject` proti MongoDB v Testcontainers. „Před TS14“ = API z commitu před změnami (git worktree) se stejným skriptem a stejnými daty; měření na stejném počítači hned po sobě.

| Požadavek | Před TS14 | Po TS14 |
|---|---|---|
| `PATCH /api/tasks/:id` | 103,6 ms | 4,1 ms |
| dokončení + znovuotevření | 199,9 ms | 28,5 ms |
| nový úkol nejvyšší úrovně (4 990 sourozenců) | 100,7 ms | 22,0 ms |
| načtení stavu: celý projekt / `task.update` / `task.complete` / `task.create` | 97,8 ms | — / 1,0 / 13,0 / 17,4 ms |

Zbylý čas u dokončení a založení je kostra a sourozenci velkého oddílu (lineární s počtem úkolů v oddílu, ale bez názvů a poznámek).

## 6. TS15 — verze Node

- `.nvmrc` = `24`, stejná hlavní verze jako `node:24-alpine` v `apps/api/Dockerfile` i v buildu `apps/web/Dockerfile`. Všechny tři joby v `ci.yml` (`checks`, `test`, `e2e`) mají `node-version-file: .nvmrc`; proměnná `NODE_VERSION: 26` zmizela.
- Nový krok v `checks` „Node v image odpovídá .nvmrc“ hledá v obou Dockerfile `FROM node:<.nvmrc>-alpine`. PR, která změní jen jedno z nich (např. Dependabot s novou hlavní verzí image), skončí chybou.
- `engines: >=24` zůstává. Vývoj na Node 26 funguje: testy prošly lokálně na 26.12.1 i na 24.23.0 (tabulka v kap. 1). `nvm use` i fnm podle `.nvmrc` přepnou na 24.
- **Rozhodnutí: bez matice 24 + 26.** Produkce běží jen na 24 a matice by zdvojnásobila nejdražší joby (API s Testcontainers, E2E) kvůli verzi, která se nikde nenasazuje. Novější verzi pokryje vývoj lokálně; při přechodu produkce na další LTS se změní `.nvmrc` a oba Dockerfile v jedné PR.

## 7. Testy

| Úroveň | Soubor | Co hlídá |
|---|---|---|
| doména | `transfer.test.js` | TS11: buňky se znakem vzorce (i s apostrofy, poznámka s odrážkou, název oddílu) v CSV nezačínají znakem vzorce a po importu jsou beze změny; import cizího CSV apostrof odebere jen před znakem vzorce |
| doména | `reads.test.js` | TS14: kap. 5.3 |
| API | `audit.test.js` | TS12: neúspěšné přihlášení s pseudonymem (stejný pro velká písmena, jiný pro jiný e-mail, nejde dopočítat bez klíče), jedno `rate_limited` na okno, přihlášení se zařízením; registrace (špatný kód, obsazený e-mail), změna hesla (špatné a správné heslo), odvolaná cookie, požadavek z cizího webu, odhlášení ostatních, smazání účtu, odhlášení; v logu není e-mail ani heslo |
| API | `trash.test.js` | TS13: projekt 320 úkolů × 20 000 znaků `€` (~19 MB): smazání (≥ 5 částí, popis koše, TTL částí), „Zpět“, znovu smazání a obnovení z koše (všechny poznámky celé), trvalé smazání smaže části a „Zpět“ vrátí `UNDO_STALE`, smazání účtu smaže zbylé části; malý před-obraz zůstává v operaci; koš ukáže smazání bez popisu (z doby před TS13) |
| API | `command-state.test.js` | TS14: kap. 5.3; cizí vlastník nedostane nic |

Existující testy kvót, „Zpět“, souběhu (`undo-isolation-concurrency.test.js`), koše, pohledů a hledání prošly beze změny. Pomocník `useApp` přijímá `logger` (testy auditních logů).

## 8. Postup aktualizace existující instance

1. `git pull`, potom `docker compose up -d --build`. Změna `logging` v `compose.yaml` vytvoří všechny kontejnery znovu (krátký výpadek). API při startu založí nové indexy (`tasks {ownerId, sectionId, parentId}`, TTL `opChunks`). Migrace dat není potřeba; smazání z doby před TS13 koš zobrazí (kap. 4.1).
2. Na hostiteli nastavit cron s `ops/monitor/check.sh` (kap. 3.3), ideálně s `MONITOR_PING_URL` u stejné služby jako `BACKUP_PING_URL`.
3. Auditní události jsou v `docker compose logs api` (filtr `"event":`).
4. Vývoj: `nvm use` (nebo fnm) přepne na Node 24 podle `.nvmrc`.

## 9. Omezení

- **TS11:** tabulkový procesor ukáže úvodní apostrof jako součást textu (např. `'- odrážka`); to je známá cena opravy podle OWASP. Import odebere apostrof před znakem vzorce i u CSV z jiné aplikace, takže hodnota, která tam opravdu začínala `'=`, ho ztratí. JSON záloha se netýká (vzorce nevyhodnocuje nic).
- **TS12:** logy zůstávají na serveru (`json-file`, nejvýš 50 MB na službu); jak dlouhé období to pokryje, záleží na provozu. Centrální úložiště ani upozornění na konkrétní události projekt nemá, hledat se musí ručně (`grep`). Pseudonymy e-mailů se po rotaci klíče cookie změní. Skript hlídání potřebuje cron na hostiteli; s healthchecks.io ověřen nebyl, jen s lokálním HTTP serverem.
- **TS13:** obnovení a „Zpět“ skládají celý před-obraz v paměti API (u největšího projektu desítky MB; součet poznámek účtu omezuje kvóta 50 MiB). Odpověď obnovení obsahuje všechny obnovené dokumenty.
- **TS14:** celý projekt dál čtou `project.delete`, export CSV a obrazovka projektu (`GET /api/projects/:id`). Kostra a sourozenci rostou s velikostí oddílu (kap. 5.6). Správnost spoléhá na invarianty I2 a I3 (podstrom a předci v oddílu svého úkolu); vynucuje je doména a hlídají je testy, data, která by je porušila, nevznikají. Hledání bez indexu dál prochází úkoly vlastníka v MongoDB (limit 120 hledání za minutu, kvóta 50 000 úkolů).
- **TS15:** CI na GitHubu podle reportu N12–N13 zatím neběželo; nový krok i `node-version-file` ověřily jen actionlint a ruční spuštění kontroly.
- **Nová položka TS21:** `ops/mongo/entrypoint.sh` (TS8) po restartu stejného kontejneru skončí „cannot create /tmp/mongo-keyfile: Permission denied“. Soubor z minulého startu patří uživateli `mongodb` a jádro s `fs.protected_regular` (výchozí u systemd; na vývojovém počítači `2`) rootovi zakáže ho v `/tmp` přepsat. Vývojová MongoDB tak restartovala dokola (59 restartů), dokud ji `npm run db:up` kvůli změně `compose.yaml` nevytvořil znovu. V produkci by stejně dopadl každý restart hostitele nebo Dockeru. Položka TS21 v seznamu popisuje opravu (`rm -f` před zápisem) i test; tento report ji neopravuje, nepatří do TS11–TS15.

## 10. Kudy do kódu

| Soubor | Obsah |
|---|---|
| `packages/domain/src/transfer/csv.js`, `csv-project.js` | TS11: `escapeFormula`, `unescapeFormula`, použití v exportu a importu |
| `apps/api/src/http/audit.js` | TS12: `audit`, `emailHasher` |
| `apps/api/src/routes/auth.js`, `plugins/auth.js`, `http/csrf.js`, `http/errors.js`, `http/attempts.js` | TS12: události, názvy limitů, `firstOverLimit` |
| `compose.yaml` | TS12: `x-logging` a `logging` u všech služeb |
| `ops/monitor/check.sh` | TS12: hlídání restartů, zastavených kontejnerů a `unhealthy` |
| `apps/api/src/db/op-before.js` | TS13: `storeBefore`, `loadBefore`, `dropBeforeChunks`, `trashSummary` |
| `apps/api/src/db/run-command.js`, `db/undo.js`, `routes/trash.js` | TS13: popis koše a části při zápisu, čtení v „Zpět“ a koši, trvalé smazání; TS14: `loadCommandState`, `assertLoadedFully` |
| `packages/domain/src/commands/reads.js` | TS14: `commandReads`, `SIBLING_FIELDS` |
| `packages/domain/src/commands/tasks.js`, `trash.js` | TS14: `reopenTargetSection` a `restorePlace` sdílené s `commandReads` |
| `apps/api/src/db/project-state.js` | TS14: `loadCommandState` (kostra oddílu, sourozenci), `loadProjectState` pro celý projekt |
| `apps/api/src/db/usage.js` | TS14: kvóta úkolů v projektu z databáze |
| `apps/api/src/read-models/task-context.js`, `views.js` | TS14: pohledy a hledání bez poznámek |
| `apps/api/src/db/mongo.js`, `e2e/global-setup.js` | TS13, TS14: indexy, úklid `opChunks` v E2E |
| `.nvmrc`, `.github/workflows/ci.yml` | TS15 |
