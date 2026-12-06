# Onward — report z implementace TS16–TS19

Verze 1.0 · 6. 12. 2026 · navazuje na `docs/TECHDEBT-AND-SECURITY.md` (v1.5), reporty `ONWARD-REPORT-TS11-TS15.md`, `ONWARD-REPORT-TS21.md` a reporty N1–N16 (`docs/reports-Nx/`)

Všechny čtyři položky jsou technický dluh (D) kolem kontroly kvality: co CI ověří dřív, než se image dostane do produkce. Kde položka nechávala rozhodnutí otevřené, kapitola ho uvádí i s důvodem.

## 1. Shrnutí

| Položka | Co projekt dostal |
|---|---|
| **TS16** Smoke test produkčního stacku | `npm run smoke` (`scripts/smoke.sh`) sestaví image z Dockerfile, spustí `compose.yaml` jako samostatný projekt compose, založí účet přes CLI v image API a pustí Playwright proti `https://localhost`. Ověří hlavičky a kompresi z Caddy, směrování `/api`, `try_files`, kontrolu cizího původu (TS9) a `TRUST_PROXY` za Caddy, přihlášení a start aplikace bez sítě; nakonec restartuje MongoDB (TS21). V CI je to job `smoke` a image se publikují až po něm. |
| **TS17** Typová kontrola | `npm run typecheck`: TypeScript 7 (`tsc --noEmit`) nad `jsconfig.json` ve všech třech workspacích, `strict: false`, krok v jobu `checks`. Opraveno přes 650 chyb (web 554, API a doména přes 100), bez `@ts-ignore` a bez nových `any`. |
| **TS18** Jeden kontrakt API | Tabulka „příkaz → HTTP požadavek“ (`COMMAND_HTTP`) se přesunula z webu do `@onward/domain`. Test `contract.test.js` pošle každý požadavek z tabulky skutečnými trasami API a stav na serveru porovná se stavem, který z téhož příkazu spočítá doména (optimistická změna klienta). |
| **TS19** Migrace s evidencí | `apps/api/src/db/migrations.js`: seznam migrací v pořadí, záznam v kolekci `migrations`, běh při startu API před indexy a `listen`, CLI `npm run migrate -w apps/api`. `migrateOpsTtl` je první migrace; druhá doplňuje popis koše u starých smazání (TS13), takže zmizela přechodná větev v `GET /api/trash`. |

| Kontrola | Výsledek |
|---|---|
| Unit testy domény | 270/270 |
| Integrační testy API (skutečná MongoDB s přihlášením) | 145/145 (8 nových: TS18 2, TS19 6; testy migrace TTL a koše bez popisu přesunuty z `trash.test.js`) |
| Komponentové testy FE | 144/144 (beze změny) |
| E2E v prohlížeči | 38/38 |
| Smoke test produkčního stacku (`npm run smoke`) | 5/5 + restart MongoDB, ~35 s s image z cache |
| `npm run typecheck` | 0 chyb ve všech třech workspacích |
| ESLint, `prettier --check .`, build webu, actionlint, shellcheck (`scripts/smoke.sh`) | čisté |
| Kontrolní rozbití testu | smoke s `TRUST_PROXY: ""` selže; kontrakt bez `note` v těle `task.create` a s překlepem v cestě `section.move` selže |

## 2. TS16 — smoke test produkčního stacku

### 2.1 Průběh (`scripts/smoke.sh`)

1. `docker compose -p onward-smoke up --build --wait mongo api web`: sestaví image `api` a `web` z Dockerfile a čeká na healthchecky (MongoDB včetně zakládání uživatelů z TS8, API `GET /api/health`). Služba `backup` se nespouští: její healthcheck čeká na první zálohu (`start_period` 1 h).
2. `docker compose exec -T api node apps/api/src/cli/create-user.js …`: účet přes CLI v produkčním image (ověří i CLI a připojení `onward` s heslem ze secretu).
3. `playwright test --config playwright.smoke.config.js` proti `https://localhost` (testy v `e2e/smoke/`, hlavní E2E je ignoruje).
4. `docker compose restart mongo` a znovu `--wait` na zdravý stack, `GET /api/health` přes Caddy (TS21).
5. Vždy `down --volumes`; při chybě nejdřív posledních 200 řádků logů `mongo`, `api` a `web`.

Samostatný projekt compose (`onward-smoke`) má vlastní kontejnery i svazky, vývojová databáze (`npm run db:up`, projekt `onward`) zůstane netknutá. `SMOKE_KEEP=1` nechá stack běžet pro ladění.

### 2.2 Co testy ověřují

| Test | Ověří | E2E nad Vite to neviděl |
|---|---|---|
| hlavičky a statika | CSP bez `unsafe-`, `X-Frame-Options`, `nosniff`, `Referrer-Policy`, COOP; bez HSTS na `localhost` (TS1); `sw.js` `no-cache`; `/assets/*` `immutable` a `content-encoding: gzip` (`encode`) | Caddyfile |
| směrování | `/api/health` přes Caddy, neznámá `/api/…` vrací problem+json 404 z API (ne `index.html`), hluboký odkaz `/p/<id>` vrací `index.html` (`try_files`) | Caddyfile |
| TS9 za Caddy | `Sec-Fetch-Site: cross-site` a cizí `Origin` → 403 `CROSS_SITE`; `Origin: https://localhost` projde, protože Caddy předává původní `Host` | proxy |
| `TRUST_PROXY` | neúspěšné přihlášení; IP v auditní události `auth.login_failed` (TS12) není adresa kontejneru Caddy | proxy, auditní log v image |
| prohlížeč | přihlášení, žádné porušení CSP v konzoli, service worker převezme stránku a aplikace se po přepnutí do offline znovu načte (TS1, N7) | produkční build za Caddy |

Caddy pro `localhost` podepisuje certifikát vlastní interní certifikační autoritou. Playwright proto běží s `ignoreHTTPSErrors` a Chromium s `--ignore-certificate-errors`; bez toho by se service worker nezaregistroval (chyba SSL při stahování `sw.js`).

**Kontrolní běh:** s `TRUST_PROXY: ""` (dočasný `compose.override.yaml`) test `TRUST_PROXY` selhal, API vidělo adresu Caddy `172.20.0.4`.

### 2.3 CI

Job `smoke` běží po `checks`, `test` a `e2e` (stejný Node z `.nvmrc`, `npm run secrets`, Chromium). Při chybě nahraje `test-results-smoke/` a `playwright-report-smoke/`. **Rozhodnutí:** položka navrhovala smoke až po `images`. Takhle by se ale image z `main` publikovaly dřív, než smoke prošel. `images` teď čeká na `smoke` (`needs: [checks, test, e2e, smoke]`), smoke si image sestaví sám (bez cache GHA, pár minut navíc).

## 3. TS17 — typová kontrola JSDoc

### 3.1 Nastavení

| Workspace | `jsconfig.json` |
|---|---|
| `packages/domain` | nové: `module`/`moduleResolution: nodenext`, `types: ["node"]`, `include: ["src", "test"]` |
| `apps/api` | nové: stejné jako doména |
| `apps/web` | existující, přidáno `types: ["vite/client", "vite-plugin-pwa/client"]` (CSS moduly, `?raw`, `virtual:pwa-register`) |

Všude `checkJs: true`, `strict: false`, `noEmit`, `skipLibCheck`; u domény a API `maxNodeModuleJsDepth: 0` (jinak `jsconfig.json` kontroluje i JavaScript balíčků v `node_modules`, např. `events` a `punycode`). Kořenový skript `typecheck` spustí `tsc -p` postupně pro všechny tři. Nové vývojové závislosti v kořeni: `typescript` (7.0.2), `@types/node` (24, jako produkce), `@types/react`, `@types/react-dom`.

**Rozhodnutí:** kód zůstává čistý JavaScript (architektura, kap. 1: zadavatel TypeScript nechce). TypeScript je jen kontrola nad JSDoc, nic nepřekládá a do image se nedostane.

### 3.2 Co se opravovalo

TypeScript 7 bere v JavaScriptu nepopsaný parametr jako povinný a destrukturovaná props komponent bez JSDoc také. Většina chyb proto zmizela popisem na jednom místě, ne úpravou volání:

| Oblast | Oprava |
|---|---|
| web: `t(key, params)`, `useT()` (~300 chyb) | JSDoc v `i18n/index.js` (`params` volitelné) |
| web: props komponent (~116) | typedef props u `Icon`, `EmptyState`, `PageHeader`, dialogů, `Fab`, `ActionMenu`, `Checkbox`, `ToastItem` … |
| web: cache dotazů | `keys.project(id)` vrací `DataTag` se `ProjectState`, `getQueryData` je typované všude |
| doména | typedefy `Project`, `Section`, `Task` doplněné o pole z N14 a N16 (`view`, `doneSectionId`, `archivedAt`, `doneFromSectionId`); `index.js` exportuje typedefy pro `import('@onward/domain').Task` |
| API | `src/types.d.ts`: dekorace Fastify (`app.mongo`, `app.quotas`, `requireUser`, `userLimit`, `request.userId`, `request.sessionId`) a typy kolekcí: `users`, `sessions`, `migrations` mají vlastní typ dokumentu, ostatní `{ _id: string, [pole]: unknown }` (výchozí typy ovladače počítají s `ObjectId`) |
| API testy | `test/vitest.d.ts` pro hodnoty z `inject()` (Testcontainers) |

Opravy změnily jen typy a pár výrazů bez vlivu na chování (`String(note)` místo neověřeného `unknown`, `getTime()` u rozdílu dat, `rank` z projekce převedený na string). Žádný `@ts-ignore` / `@ts-expect-error` nepřibyl (jeden starší v `ui/Button.jsx` zůstal). Kde typ knihovny neodpovídá záměru (persister ukládá do IndexedDB objekty, typy čekají string), je přetypování přes `unknown` s komentářem.

## 4. TS18 — jeden kontrakt API

- `apps/web/src/api/http.js` → `packages/domain/src/commands/http.js`, export `COMMAND_HTTP` a `SERVER_ONLY_COMMANDS` (`trash.restore`: obnovení skládá server z před-obrazu, klient ho posílá jako `POST /api/trash/:opId/restore`). Klient (`useCommand.js`) importuje tabulku z `@onward/domain`.
- `apps/api/test/contract.test.js`:
  1. klíče `COMMAND_HTTP` + `SERVER_ONLY_COMMANDS` = klíče `COMMANDS` (nový příkaz bez požadavku test shodí),
  2. 28 kroků, které projdou všemi 21 příkazy z tabulky (projekty, oddíly, úkoly včetně přesunu mezi projekty, oddílu pro dokončené, archivace a smazání). Pro každý krok: stav ze serveru (`GET /api/projects`, `GET /api/projects/:id`) → `executeCommand` v doméně → požadavek z `COMMAND_HTTP` přes `app.inject` → stav ze serveru se musí rovnat stavu z domény (bez časů a `rev`, které nastavuje server).

**Rozhodnutí:** položka nabízela i registraci tras API z tabulky v doméně. Trasy ale nesou víc než metodu a cestu (rozsah projektů pro `resolveScope`, dva příkazy na jedné `PATCH` podle těla). Sdílená tabulka pro klienta a test, který ověří skutečné trasy proti doméně, chrání kontrakt stejně a server zůstal beze změny. Test odhalí chybějící trasu (404), špatnou metodu či cestu i pole, které klient do těla nepošle (server by použil výchozí hodnotu a stav by se od domény lišil); kontrolně ověřeno na obou případech.

## 5. TS19 — migrace s evidencí

```js
// apps/api/src/db/migrations.js
export const MIGRATIONS = [
  { id: 'n6-ops-expires-at', description: '…', up: async (db) => { … } },
  { id: 'ts13-trash-summary', description: '…', up: async (db) => { … } },
];
```

| Pravidlo | Proč |
|---|---|
| `id` je trvalé, nové migrace jen na konec seznamu | pořadí = pořadí v seznamu, záznam v `migrations` se páruje podle `id` |
| záznam `{ _id: id, appliedAt, durationMs, description }` až po úspěšném `up` | spadlá migrace nemá záznam a příště proběhne znovu; další migrace v pořadí se mezitím nespustí |
| migrace musí být idempotentní | pád mezi `up` a zápisem záznamu nebo souběžný běh (API při startu + CLI) nic nerozbije; proto bez zámku |
| při startu API: migrace → `ensureIndexes` → `listen` (`server.js`) | nový unikátní index může potřebovat opravená data; API běží v jedné instanci |
| záznam neznámé migrace → varování v logu (`db.migration_unknown`) | databázi upravila novější verze API (návrat ke starší verzi) |

- **`n6-ops-expires-at`**: dosavadní `migrateOpsTtl` (zahodí index `at_1`, doplní `expiresAt` starým operacím). TTL index `ops {expiresAt}` se teď zakládá v `ensureIndexes` s ostatními.
- **`ts13-trash-summary`**: smazáním z doby před TS13 doplní `ops.trash` z před-obrazu. `GET /api/trash` proto už nepotřebuje přechodnou větev, která popis počítala za běhu.
- **CLI**: `npm run migrate -w apps/api` spustí čekající migrace a vypíše stav (`✓` proběhlé s časem, `…` čekající, `?` neznámé); `-- --status` jen vypíše stav. V produkci `docker compose exec api node apps/api/src/cli/migrate.js`.
- Nová databáze projde všemi migracemi naprázdno a dostane jejich záznamy. Testy (`useApp`) dělají totéž co `server.js`.

Existující instance při prvním startu nové verze spustí obě migrace (záznamy zatím nemá); obě jsou idempotentní, `n6-ops-expires-at` na aktuálních datech nic nezmění.

## 6. Testy

| Úroveň | Soubor | Co hlídá |
|---|---|---|
| API | `contract.test.js` | TS18: kap. 4 |
| API | `migrations.test.js` | TS19: nová DB má záznam každé migrace a podruhé nic nespustí; `n6-ops-expires-at` (`expiresAt` 24 h po `at`, index `at_1` zmizí, opakování nespadne); `ts13-trash-summary` (popis shodný s TS13, koš položku ukáže); pořadí, zastavení po chybě bez záznamu a opakování; varování u neznámé migrace; CLI `--status` a běh |
| smoke | `e2e/smoke/stack.spec.js` | TS16: kap. 2.2 |
| CI | `npm run typecheck` | TS17 |

## 7. Postup aktualizace existující instance

1. `git pull`, `docker compose up -d --build`. API při startu zapíše záznamy migrací a doplní popis koše starým smazáním (log `db.migration`).
2. Vývoj: `npm install` (TypeScript a typy), před odesláním změn `npm run typecheck`; `npm run smoke` potřebuje Docker a volné porty 80 a 443.

## 8. Omezení

- **TS16:** smoke neověřuje službu `backup` (pokrývá ji `backup.test.js`), skutečnou doménu s certifikátem od Let's Encrypt ani HSTS (jen jeho nepřítomnost na `localhost`). Image si job sestaví sám bez cache, publikuje je až job `images` (sestaví znovu z cache GHA), smoke tedy netestuje bajt po bajtu tentýž image, jen stejný Dockerfile a commit. GitHub Actions podle reportu N12–N13 zatím neběželo, job je ověřený lokálně a actionlintem.
- **TS17:** `strict: false`, takže chybějící `null` kontroly a implicitní `any` TypeScript nehlásí. Přísnější režim jde zapínat po workspacích. Kontrolují se `src` a testy workspaců; `e2e/`, `scripts/` a konfigurace Playwrightu a Vite (kromě `vite.config.js`) ne. Starší `any` v JSDoc webu (např. `ProjectContext`, `ViewTaskRow`) zůstaly.
- **TS18:** test ověřuje kroky, které obsahuje. Nové pole v těle příkazu chrání, jen když ho některý krok použije (návod v reportu MVP, krok 6).
- **TS19:** migrace nemají cestu zpět (`down`); návrat ke starší verzi API řeší záloha (TS5). Běh bez zámku spoléhá na idempotenci každé migrace; to musí hlídat autor nové migrace.

## 9. Kudy do kódu

| Soubor | Obsah |
|---|---|
| `scripts/smoke.sh`, `playwright.smoke.config.js`, `e2e/smoke/stack.spec.js` | TS16 |
| `.github/workflows/ci.yml` | TS16 job `smoke`, `images` po něm; TS17 krok `typecheck` |
| `packages/domain/jsconfig.json`, `apps/api/jsconfig.json`, `apps/web/jsconfig.json`, `package.json` (`typecheck`) | TS17 |
| `apps/api/src/types.d.ts`, `apps/api/test/vitest.d.ts`, `packages/domain/src/index.js` (typedefy) | TS17 |
| `packages/domain/src/commands/http.js`, `apps/web/src/api/useCommand.js`, `apps/api/test/contract.test.js` | TS18 |
| `apps/api/src/db/migrations.js`, `apps/api/src/cli/migrate.js`, `apps/api/src/server.js`, `apps/api/src/db/mongo.js` | TS19 |
| `apps/api/src/routes/trash.js` | TS19: bez přechodné větve popisu koše |
