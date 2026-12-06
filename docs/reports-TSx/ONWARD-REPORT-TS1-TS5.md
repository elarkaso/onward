# Onward — report z implementace TS1–TS5 (bezpečnost)

Verze 1.0 · 5. 12. 2026 · navazuje na `docs/TECHDEBT-AND-SECURITY.md` (v1.0) a reporty N1–N13 (`docs/reports-Nx/`)

Stejný styl jako reporty nice-to-haves: nejdřív „proč“, potom „jak“ na skutečném kódu. Všech pět položek jsou bezpečnostní rizika střední závažnosti pro nasazení podle `compose.yaml` na veřejném serveru. Kde položka nechávala rozhodnutí otevřené, kapitola ho uvádí i s důvodem.

## 1. Shrnutí

| Položka | Co projekt / uživatel dostal |
|---|---|
| **TS1** Bezpečnostní hlavičky | Caddy posílá aplikaci CSP bez inline skriptů a `eval`, zákaz vložení do rámu, `nosniff`, `Referrer-Policy` a `Cross-Origin-Opener-Policy`. HSTS jen pro skutečnou doménu, i pro `/api`. Inline skript z `index.html` je v `public/boot.js`. |
| **TS2** JSON parser | Neprázdné tělo čte výchozí parser Fastify (`secure-json-parse`), takže `__proto__` i `constructor.prototype` vrací 400. Tělo, které není objekt (`"x"`, `[]`, `1`, `null`), vrací 400 `VALIDATION` místo 500. |
| **TS3** Data po odvolání přihlášení | Odvolané přihlášení vrací 401 `SESSION_REVOKED`. Klient po každé 401 smaže data i frontu změn z paměti a z IndexedDB. Přihlašovací obrazovka vysvětlí, proč uživatel skončil odhlášený. |
| **TS4** Registrace | Výchozí `REGISTRATION=closed` v API i v compose. Při `open` v produkci API při startu varuje v logu. Nové heslo nesmí být mezi ~46 000 nejčastějšími hesly z úniků ani e-mailem účtu (`WEAK_PASSWORD`). |
| **TS5** Zálohy | Vlastní image `ops/backup`: archiv šifrovaný `age` na veřejný klíč a kopie mimo server přes rclone. Starý archiv se maže až po úspěšné záloze. K dispozici je healthcheck, ping monitoringu a skript obnovy. Test v CI ověřuje celou cestu záloha → obnova → API. Dialog smazání účtu uvádí, jak dlouho data zůstanou v zálohách. |

| Kontrola | Výsledek |
|---|---|
| Unit testy domény | 239/239 (beze změny) |
| Integrační testy API (skutečná MongoDB) | 84/84 (6 nových: TS2 1, TS4 2, TS5 3; 3 existující rozšířené o `SESSION_REVOKED`) |
| Komponentové testy FE | 139/139 (21 nových: `boot.js` 19, TS3 1, hashe CSP 1) |
| E2E v prohlížeči | 30/30 (3 nové: TS3 1, TS1 2) |
| ESLint, `prettier --check .`, build | čisté |
| actionlint, shellcheck (`ops/backup/*.sh`), `caddy validate`, `docker compose config` | bez nálezů |

## 2. TS1 — bezpečnostní hlavičky

### 2.1 Co Caddy posílá

`@fastify/helmet` nastavoval hlavičky jen odpovědím `/api/*`. HTML, JS a service worker servíruje Caddy a ten dřív neposílal žádné bezpečnostní hlavičky. Cizí stránka tak mohla aplikaci vložit do `<iframe>` a nechat uživatele „kliknout“ na jednoklikovou akci (clickjacking). Nově `handle { … }` v `Caddyfile` posílá:

| Hlavička | Hodnota | Proč |
|---|---|---|
| `Content-Security-Policy` | `default-src 'self'; script-src 'self'; style-src 'self' 'sha256-…' 'sha256-…'; img-src 'self' data:; font-src 'self'; connect-src 'self'; worker-src 'self'; manifest-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'` | Skripty, styly, písmo, API a service worker jen z vlastního původu. Žádné `'unsafe-inline'` ani `'unsafe-eval'`. `frame-ancestors 'none'` zakáže vložení do rámu. |
| `X-Frame-Options` | `DENY` | totéž pro prohlížeče, které `frame-ancestors` neznají |
| `X-Content-Type-Options` | `nosniff` | prohlížeč nehádá typ souboru (JS podstrčený jako obrázek) |
| `Referrer-Policy` | `no-referrer` | adresy projektů a úkolů (`/p/<id>/u/<id>`) neodejdou na cizí weby |
| `Cross-Origin-Opener-Policy` | `same-origin` | okno otevřené z cizí stránky nemá přístup k oknu aplikace |
| `Strict-Transport-Security` | `max-age=31536000; includeSubDomains` | jen pro skutečnou doménu (matcher `not host localhost 127.0.0.1`), na úrovni celého webu včetně `/api` |

**HSTS má jediného vlastníka.** Helmet ho posílal i na `https://localhost`, takže prohlížeč pak vynucoval HTTPS i pro jiné vývojové servery na `localhost`. V API je teď vypnutý (`strictTransportSecurity: false`) a HSTS posílá Caddy, kde končí TLS, a to jen pro skutečnou doménu. Ostatní hlavičky helmetu na `/api` zůstávají.

### 2.2 Co CSP vyžadovala v kódu

| Překážka | Řešení |
|---|---|
| Inline skript v `index.html` (téma a jazyk před prvním vykreslením, N1 a N8) | Přesunut do `apps/web/public/boot.js` a načítaný blokujícím `<script src="/boot.js">` v `<head>`, takže probliknutí tématu nevzniká. Nabízely se dvě cesty: hash v CSP, nebo samostatný soubor. Hash by se změnil při každé úpravě formátování, proto samostatný soubor. Ruční kopie logiky `resolveTheme()` / `resolveLocale()` zůstala, protože `public/` Vite nesestavuje a skript nemůže nic importovat. Shodu teď hlídá test (`src/boot.test.js`, 19 kombinací volby, systému a jazyků prohlížeče nad stejným zápisem do localStorage, jaký dělá aplikace). Service worker soubor ukládá jako ostatní `*.js`. |
| Zod 4 při vytváření schémat zkouší `new Function` (rychlejší „JIT“ validace) | `apps/web/src/zod-config.js` nastaví `z.config({ jitless: true })` a importuje se v `main.jsx` jako první, ještě před doménou. Bez toho by každé načtení hlásilo porušení CSP, i když Zod chybu zachytí. Server JIT používá dál. `zod` je proto přímou závislostí `apps/web`. |
| React Aria vkládá dva prvky `<style>` (`usePress` všude, `usePreventScroll` jen na iOS) | Povolené hashem obsahu v `style-src`. Na nonce nejsou podmínky: `index.html` je statický a ukládá ho service worker. Po aktualizaci React Aria se obsah může změnit, proto `src/csp.test.jsx` obě vložení v jsdom vyvolá a hashe porovná s `Caddyfile`. Ověřil jsem, že s chybným hashem test selže. |

Problém se `<style>` z React Aria v analýze TS1 chyběl. Našel ho až E2E test (2.3): sběr událostí `securitypolicyviolation` ukázal `style-src-elem inline` a Chrome v hlášce „Applying inline style violates…“ uvedl hash, který odpovídá obsahu stylu z `usePress`. Aplikace přitom fungovala dál, zablokovaný styl jen chyběl.

### 2.3 Ověření

- **E2E pod stejnou CSP jako produkce.** `vite preview` (projekt `pwa` v Playwrightu) čte blok `header { … }` přímo z `Caddyfile` (`caddySecurityHeaders()` ve `vite.config.js`, jen při `isPreview`, protože build v Dockerfile `Caddyfile` v kontextu nemá). Hlavičky tak mají jediný zdroj. Test `e2e/security.spec.js` projde přihlášení, založení projektu a úkolu, detail s poznámkou, písmo Inter, SVG sprite a tmavé téma z `boot.js` po obnovení stránky. Přitom sbírá události `securitypolicyviolation` i hlášky konzole a nesmí žádnou najít. Druhý test vloží aplikaci do `<iframe>` a čeká na odmítnutí kvůli `frame-ancestors 'none'`.
- **Stávající test offline / PWA** (`trash-offline.spec.js`, `@pwa`) prošel pod CSP: service worker, IndexedDB i fronta změn fungují.
- **Caddy v Dockeru** (`caddy:2-alpine`, skutečný `Caddyfile`): `caddy validate` prošel. Na `https://localhost` přišly všechny hlavičky bez HSTS. Na `http://onward.test` (náhrada skutečné domény) přišlo HSTS na `/` i na `/api/health`, CSP jen na statice. `/assets/*` si drží `Cache-Control: immutable`.

## 3. TS2 — JSON parser

```js
// apps/api/src/app.js
const parseJson = app.getDefaultJsonParser('error', 'error'); // secure-json-parse
app.addContentTypeParser('application/json', { parseAs: 'string' }, (request, body, done) => {
  if (body === '') return done(null, {}); // POST …/complete s Content-Type a bez těla
  parseJson(request, body, (error, value) => {
    if (error) return done(error); // nevalidní JSON, __proto__, constructor.prototype → 400
    if (value === null || typeof value !== 'object' || Array.isArray(value)) {
      return done(new DomainError('VALIDATION', 'JSON body must be an object'));
    }
    done(null, value);
  });
});
```

| Tělo | Dřív | Teď |
|---|---|---|
| `{"__proto__": {…}}`, `{"constructor": {"prototype": …}}` | prošlo do `commandHandler` (`{ ...body, ...params }`) a do klíče limitu přihlášení, zod pak neznámé klíče zahodil | 400 `VALIDATION` už v parseru |
| `"x"` na `PATCH /api/sections/:id` | `'collapsed' in "x"` → TypeError → 500 `INTERNAL` a chyba v logu | 400 `VALIDATION` |
| `[]`, `1`, `null` | různě, podle trasy | 400 `VALIDATION` |
| prázdné tělo s `Content-Type: application/json` | `{}` | `{}` (beze změny) |

Kontrola „tělo je objekt“ je v parseru, ne v jednotlivých trasách. Žádná trasa API jiné JSON tělo nepřijímá (import posílá `{ format, data }`), takže stačí jedno místo.

## 4. TS3 — data v zařízení po odvolání přihlášení

### 4.1 Rozhodnutí: server rozliší `SESSION_REVOKED`

Položka nechávala otevřené, zda rozlišit odvolané přihlášení od vypršelé cookie. **Rozlišuje se.** `requireUser` vrací 401 `SESSION_REVOKED`, když cookie je platná, ale verze přihlášení nesedí nebo uživatel neexistuje. Stává se to po změně hesla, po „Odhlásit ostatní zařízení“ a po smazání účtu. Chybějící nebo vypršelá cookie dál vrací `UNAUTHORIZED`. Kód neprozradí nic, co by držitel cookie nevěděl. Uživatel ale pochopí, proč ho aplikace odhlásila a proč jsou data pryč. Cookie se při první `SESSION_REVOKED` smaže, takže další požadavky už dostanou obyčejnou `UNAUTHORIZED`.

### 4.2 Průběh

```mermaid
sequenceDiagram
  participant B as Cizí zařízení
  participant API
  participant L as Vlastní zařízení
  L->>API: POST /api/auth/sessions/revoke (sessionVersion + 1)
  B->>API: GET /api/projects (stará cookie, třeba po otevření aplikace z cache)
  API-->>B: 401 SESSION_REVOKED + smazaná cookie
  Note over B: signOutOnUnauthorized: me = null → AuthGate → /login,<br/>fronta změn a dotazy pryč, persister.removeClient()
  Note over B: /login: „Přihlášení na tomto zařízení bylo ukončeno…<br/>Data uložená v zařízení jsme smazali.“
```

`signOutOnUnauthorized` (`features/auth/session.js`) volá `client.js` při každé 401 mimo `/api/auth/*`:

1. `me = null` **na existujícím dotazu**. `queryClient.clear()` by dotaz odstranil a `AuthGate` by se o změně nedozvěděl, protože pozoruje odstraněný dotaz. Uživatel by zůstal na stránce bez dat.
2. Zahodit frontu změn (`getMutationCache().clear()`) a všechny dotazy kromě `me`.
3. `persister.removeClient()` smaže uloženou kopii v IndexedDB. Další automatický zápis cache uloží už jen „nepřihlášen“.
4. Při `SESSION_REVOKED` nastaví `sessionRevoked` v `uiStore`. `AuthGate` pak předá přihlašovací obrazovce upozornění (žlutý tón s ikonou ⚠, odlišný od zeleného „Účet byl smazán.“). `finishSignIn` příznak vynuluje.

**Neúspěšný příkaz data nevrátí.** `runCommand` při chybě obnovuje snímek cache z doby před optimistickou změnou. Po 401 by tím projekt vrátil do paměti a odtud zpět do IndexedDB. Proto se po 401 snímek neobnovuje. Změny z offline fronty se po 401 ztrácely už dřív (report N6–N7, kap. 6), teď se navíc smažou i ze zařízení.

`onward.lastUser` zůstává. Když se na zařízení znovu přihlásí stejný účet, `finishSignIn` nic dalšího nemaže, protože smazané už je. Kvůli cyklickému importu se `OFFLINE_MAX_AGE` přesunul z `queryClient.js` do `persist.js`.

### 4.3 Testy

- **Komponentový** (`api/offline.test.jsx`): změna čeká ve frontě, po připojení přijde 401 `SESSION_REVOKED`. Test ověří, že `me` je `null`, projekt není v paměti (snímek se nevrátil), fronta je prázdná a `removeClient` proběhl. Co by se příště uložilo do zařízení, obsahuje jen `me` a žádnou změnu.
- **E2E** (`accounts.spec.js`): dva prohlížeče se stejným účtem. První klikne na „Odhlásit ostatní zařízení“, druhý obnoví stránku z uložené cache. Druhý pak skončí na přihlášení s upozorněním a v IndexedDB nezůstane žádný projekt ani změna. První zařízení zůstane přihlášené. Axe na obrazovce s upozorněním nic nenašel.
- **API** (`accounts.test.js`): změna hesla, smazání účtu i odvolání zařízení vrací `SESSION_REVOKED`, další požadavek `UNAUTHORIZED`.

## 5. TS4 — registrace

### 5.1 Výchozí stav zavřený

| `REGISTRATION` | `REGISTRATION_CODE` | Režim |
|---|---|---|
| nenastaveno | nenastaveno | **`closed`** (dřív `open`) |
| `open` | nenastaveno | `open` |
| nenastaveno nebo `open` | `rodina-2026` | `code` |
| `closed` | cokoli | `closed` |

- Platí stejně v `config.js`, v `authRoutes` (výchozí parametr) i v `compose.yaml` (`${REGISTRATION:-closed}`). Neznámá hodnota nebo `code` bez kódu znamená v trasách `closed`. Jinak by prázdný kód pustil kohokoli.
- **Varování při startu:** v produkci a v režimu `open` zapíše `server.js` do logu `warn`, že účet si založí kdokoli s adresou serveru.
- **Pozor při aktualizaci:** instance, která spoléhala na výchozí `open`, má po aktualizaci registraci zavřenou. Kdo ji chce otevřenou, nastaví v `.env` vedle `compose.yaml` `REGISTRATION=open` nebo `REGISTRATION_CODE`. Existující účty se nemění. Totéž platí pro vývoj (`.env.example` to říká). E2E si registraci zapíná v `playwright.config.js`.

### 5.2 Běžná hesla

NIST SP 800-63B, na který odkazuje `schemas.js`, kromě délky požaduje porovnání se seznamem hesel z úniků. `apps/api/src/security/passwords.js` načte `common-passwords.txt`: seznam `100k-most-used-passwords-NCSC.txt` ze SecLists (UK NCSC, data z Have I Been Pwned), jen hesla od 8 znaků, malými písmeny, bez duplicit. Je to 46 483 hesel (450 kB, v paměti jedna `Set`). Porovnává se bez ohledu na velikost písmen, takže neprojde ani `Password1`. Kontrola odmítne i heslo shodné s e-mailem účtu nebo s částí před `@`, tedy slovo z kontextu služby podle NIST.

| Kde | Chování |
|---|---|
| `POST /api/auth/register` | 400 `WEAK_PASSWORD` (až po kontrole kódu pozvánky, takže nic neprozradí bez kódu) |
| `POST /api/auth/password` | 400 `WEAK_PASSWORD`; heslo ani session se nemění |
| CLI `npm run user:create` | odmítne se stejnou zprávou (u zavřené registrace je to hlavní cesta k účtu) |
| Registrace a stránka Účet | chyba u pole hesla s řešením („…Zvolte jiné, nejlépe větu, kterou si zapamatujete.“) |

Seznam je jen na serveru. V doméně by přidal 450 kB do bundle a klient stejně zobrazí chybu serveru u pole.

## 6. TS5 — zálohy

### 6.1 Služba `backup`

```mermaid
flowchart LR
  M[(MongoDB)] -->|mongodump --gzip --archive| A["age -r BACKUP_AGE_RECIPIENTS"]
  A -->|.partial-… → mv| L["./backup/onward-&lt;UTC&gt;.archive.gz.age"]
  L -->|rclone copyto| R[("BACKUP_RCLONE_REMOTE<br/>mimo server")]
  L --> P["po úspěchu: smazat starší než<br/>BACKUP_KEEP_DAYS (lokálně i vzdáleně)"]
  P --> S[".last-success + ping BACKUP_PING_URL"]
```

Image `ops/backup` vychází z `mongo:8.0` (stejné nástroje jako server) a přidává `age`, `rclone` a `curl`. Obsahuje tři skripty:

| Příkaz | Co dělá |
|---|---|
| `backup` | smyčka: záloha hned po startu, potom každých 24 h. Po selhání zkusí znovu za hodinu. `backup --once` = jedna záloha, kód 0 = úspěch. |
| `restore` | obnova z `.age` (s `--identity`), z nešifrovaného archivu nebo ze stdin (`-`). Volby `--to-db` (zkouška vedle ostré DB) a `--from-db`, `--drop` a `--stopOnError`. |
| `backup-healthcheck` | healthcheck kontejneru: poslední úspěšná záloha je mladší než interval + 2 h (26 h) |

| Proměnná (`.env`) | Výchozí | Význam |
|---|---|---|
| `BACKUP_KEEP_DAYS` | 14 | lhůta lokálně i vzdáleně. Stejnou hodnotu dostává API pro text u smazání účtu. |
| `BACKUP_AGE_RECIPIENTS` | — | veřejný klíč `age1…` (víc oddělit čárkou). Bez něj se archiv nešifruje a každý běh to zaloguje jako `WARNING`. |
| `BACKUP_RCLONE_REMOTE` | — | např. `offsite:onward-backup`. Přístup (`RCLONE_CONFIG_OFFSITE_*`) patří do `secrets/backup.env` (`env_file` s `required: false`), ne do `.env`. |
| `BACKUP_PING_URL` | — | `<url>/start`, `<url>`, `<url>/fail` (healthchecks.io a podobné) |

**Pravidla, která chrání před ztrátou záloh:**

- **Nešifrovaný archiv server neopustí.** `BACKUP_RCLONE_REMOTE` bez `BACKUP_AGE_RECIPIENTS` skončí chybou ještě před zálohou. Soukromý klíč na server nepatří, takže ukradený server ani úložiště archivy nepřečte.
- **Neúplný archiv nikdy nevypadá jako záloha.** Zápis jde do `.partial-…` a teprve po úspěchu se přejmenuje. Při chybě ho past `EXIT` smaže. `pipefail` zachytí i selhání `mongodump` uvnitř roury do `age`.
- **Staré zálohy maže až úspěšný běh.** Dřív `find -mtime +14 -delete` běžel po každém pokusu, takže po dvou týdnech chyb by zmizely všechny zálohy. Lhůta se počítá v minutách (`-mmin`), protože `-mtime` zaokrouhluje na celé dny.
- **Selhání je vidět.** Healthcheck kontejneru (`docker compose ps` → `unhealthy`), ping `/fail` a log `FAILED (line N)`. Ping monitoringu se ozve i tehdy, když služba neběží vůbec. To healthcheck sám nepozná.
- **Smyčka spouští `backup --once` jako samostatný proces.** `set -e` uvnitř funkce volané z `if` v bashi neplatí, takže chyba by se jinak ztratila.
- Klíč pro rclone, který smí jen zapisovat, ochrání vzdálené kopie i před útočníkem na serveru. Pro takový klíč je `BACKUP_RCLONE_PRUNE=false` a mazání starých kopií pak řeší pravidlo životního cyklu bucketu (`.env.example`).

### 6.2 Obnova

**Aktualizace (TS8, TS22):** pro ostrou obnovu a reset hesel použijte aktuální [postup TS22](ONWARD-REPORT-TS22-TS26.md#obnova-serverové-zálohy).

```sh
# zkouška obnovy vedle ostré DB (doporučeno po nasazení a pravidelně)
docker compose run --rm -v ./onward-backup.key:/key:ro backup \
  restore --identity /key --to-db onward_zkouska /backup/onward-2026-12-05T030000Z.archive.gz.age

# ostrá obnova bez soukromého klíče na serveru (dešifruje se na vlastním počítači)
docker compose stop api
age -d -i onward-backup.key onward-….archive.gz.age | ssh server 'cd onward && docker compose exec -T backup restore -'
docker compose start api
```

`restore` z `MONGO_URL` odvodí databázi i server. Do `--uri` dává adresu bez databáze. Které kolekce se obnoví a kam, určují jen `--nsInclude`, `--nsFrom` a `--nsTo`. Kolekce z archivu se před obnovou smažou (`--drop`), proto se před ostrou obnovou zastavuje API.

### 6.3 Test obnovy v CI

`apps/api/test/backup.test.js` sestaví image `ops/backup` přes Testcontainers. Kontejner spustí ve stejném síťovém jmenném prostoru jako MongoDB z `global-setup.js` (`withNetworkMode('container:<id>')`, MongoDB je pak na `localhost:27017`) a skripty volá přes `exec`:

1. Registrace, projekt a úkol s poznámkou → `backup --once` se šifrováním. Na disku je jediný archiv `onward-<UTC>.archive.gz.age` s hlavičkou `age-encryption.org/v1` a healthcheck je zdravý.
2. `restore` bez `--identity` selže. `restore --identity … --to-db <db>_restored` projde a **nová instance API nad obnovenou databází** přihlásí stejného uživatele stejným heslem a `GET /api/projects` i detail projektu vrátí stejná data včetně poznámky.
3. Obnova ze stdin (`age -d … | restore -`) dá stejný počet úkolů.
4. Selhání (`mongodump` na nedostupný port): kód ≠ 0, `FAILED` v logu, žádný `.partial-…`, 15 dní stará záloha zůstala a healthcheck hlásí „no successful backup yet“. Následný úspěšný běh starou zálohu smaže. Značka posunutá o 2 dny zpět → healthcheck nezdravý.
5. Kopie mimo server: bez šifrování odmítnuta. S šifrováním rclone zkopíruje archiv do „vzdáleného“ adresáře (místní cesta místo cloudu, stejné příkazy `copyto` a `delete`) a 15 dní starou vzdálenou kopii smaže.

Lokálně trvalo sestavení image několik sekund. CI job `images` image `backup` sestavuje a z `main` publikuje do GHCR vedle `api` a `web`. Testcontainers staví bez BuildKitu, proto Dockerfile místo `COPY --chmod` používá `RUN chmod`.

### 6.4 Lhůta pro data smazaného účtu

Projekt zatím nemá zásady ochrany dat. Lhůtu proto uvádí místo, kde se uživatel rozhoduje: dialog „Smazat účet“ doplní větu „Ze záloh serveru data zmizí nejpozději za 14 dní.“ Hodnotu bere z `GET /api/auth/config` (`backupRetentionDays`), kam ji API dostane z téže proměnné `BACKUP_KEEP_DAYS` jako služba `backup`, takže se text s nastavením nerozejde. Bez služby `backup` (vývoj) je hodnota `null` a věta se nezobrazí. Kdo bude zásady ochrany dat psát, převezme lhůtu z `BACKUP_KEEP_DAYS` (architektura 6.3).

## 7. Testy

| Úroveň | Soubor | Co hlídá |
|---|---|---|
| API | `commands.test.js` | TS2: `__proto__` a `constructor.prototype` → 400; `"x"`, `[]`, `1`, `null` na `PATCH /api/sections/:id` i pole na přihlášení → 400 `VALIDATION`; platný objekt a prázdné tělo projdou |
| API | `accounts.test.js` | TS4: režimy z `loadConfig`, trasy bez volby a `code` bez kódu = `closed`; `Password1`, `qwertyuiop` a e-mail jako heslo → `WEAK_PASSWORD` při registraci i změně hesla (session platí dál). TS3: `SESSION_REVOKED` po změně hesla, smazání účtu a odvolání zařízení |
| API | `backup.test.js` | TS5: kap. 6.3 |
| komponentové | `boot.test.js` | TS1: `public/boot.js` = `resolveTheme()` / `resolveLocale()` pro všechny volby; poškozené úložiště nechá výchozí hodnoty |
| komponentové | `csp.test.jsx` | TS1: hashe `<style>` z React Aria jsou v CSP v `Caddyfile` |
| komponentové | `offline.test.jsx` | TS3: kap. 4.3 |
| komponentové | `AccountPage.test.jsx` | TS5: věta o lhůtě záloh v dialogu smazání (testy počítají jen odeslané požadavky, ne načtení `/api/auth/config`) |
| E2E | `security.spec.js` (`@pwa`) | TS1: hlavičky, celý tok bez porušení CSP, odmítnutí v `<iframe>` |
| E2E | `accounts.spec.js` | TS3: cizí zařízení po odvolání (kap. 4.3) |

## 8. Omezení

- **Hashe stylů React Aria** se musí po aktualizaci knihovny přepočítat. `csp.test.jsx` na to upozorní a nový hash vypíše. Stejně tak `public/boot.js` se musí měnit spolu s `resolveTheme()` / `resolveLocale()`, což hlídá `boot.test.js`.
- **CSP mimo projekt `pwa`:** vývojový server (`npm run dev`, E2E `desktop` a `mobile`) hlavičky neposílá, protože Vite v něm vkládá inline skripty. Skutečný Caddy v kontejneru ověřuje jen ruční kontrola z 2.3; automaticky ho pokryje až TS16.
- **TS3 a víc karet:** každá otevřená karta má vlastní cache v paměti a zapisuje ji do stejné IndexedDB. Data zmizí v kartě, která dostala 401. Karta, která od odvolání nic neposlala, je smaže až při svém prvním požadavku (nejpozději po návratu do okna, `refetchOnWindowFocus`). Do té doby je může znovu uložit.
- **TS4:** `EMAIL_TAKEN` při otevřené registraci dál prozrazuje existující e-maily (záměr z N11, brzdí ho limit na IP). Seznam hesel pochází z převážně anglických úniků. Česká hesla pokrývá jen částečně (`heslo123` v něm je).
- **TS5:** obnova je jen celé databáze, ne jednoho účtu. Kontejner `backup` běží jako root, protože `./backup` na hostiteli patří rootovi ze starší verze služby. Ztráta soukromého klíče `age` znamená nepoužitelné zálohy, klíč je potřeba uložit na dvě místa mimo server. MongoDB dál běží bez autentizace (TS8). **Aktualizace (TS8):** MongoDB vyžaduje přihlášení; záloha běží jako uživatel `backup`, obnova s heslem `root` (`ONWARD-REPORT-TS6-TS10.md`). Skutečné kopírování do cloudu (S3, B2) ani ping monitoringu na reálném serveru nebyly vyzkoušeny. Test je ověřuje stejnými příkazy rclone nad místní cestou.

## 9. Kudy do kódu

| Soubor | Obsah |
|---|---|
| `Caddyfile` | TS1: CSP a další hlavičky, HSTS jen pro doménu |
| `apps/web/public/boot.js`, `apps/web/index.html` | TS1: téma a jazyk před vykreslením bez inline skriptu |
| `apps/web/src/zod-config.js`, `apps/web/src/main.jsx` | TS1: Zod bez `new Function` |
| `apps/web/vite.config.js` | TS1: `vite preview` s hlavičkami z `Caddyfile` |
| `apps/api/src/app.js` | TS2: parser JSON; TS1: helmet bez HSTS |
| `packages/domain/src/errors.js` | `SESSION_REVOKED` (401), `WEAK_PASSWORD` (400) |
| `apps/api/src/plugins/auth.js` | TS3: `SESSION_REVOKED` v `requireUser` |
| `apps/web/src/features/auth/session.js`, `app/queryClient.js`, `api/client.js`, `api/useCommand.js` | TS3: `signOutOnUnauthorized`, bez obnovy snímku po 401 |
| `apps/web/src/app/AuthGate.jsx`, `uiStore.js`, `features/auth/Login.jsx` | TS3: upozornění na přihlašovací obrazovce |
| `apps/api/src/config.js`, `routes/auth.js`, `server.js`, `cli/create-user.js` | TS4: režim registrace, varování, kontrola hesla; TS5: `backupRetentionDays` |
| `apps/api/src/security/passwords.js`, `common-passwords.txt` | TS4: seznam běžných hesel |
| `apps/web/src/features/auth/Register.jsx`, `features/account/AccountPage.jsx`, `i18n/messages/*.js` | TS4: chyba u pole hesla; TS5: lhůta záloh v dialogu smazání |
| `ops/backup/` | TS5: `Dockerfile`, `backup.sh`, `restore.sh`, `healthcheck.sh` |
| `compose.yaml`, `.env.example`, `.gitignore` | TS4: `REGISTRATION` výchozí `closed`; TS5: služba `backup`, proměnné `BACKUP_*`, `secrets/backup.env`; `/backup/` jen v kořeni |
| `.github/workflows/ci.yml` | TS5: image `backup` v jobu `images` |
| `playwright.config.js` | TS4: E2E API s `REGISTRATION=open` |
