# Onward — report z implementace TS6–TS10 (bezpečnost)

Verze 1.0 · 5. 12. 2026 · navazuje na `docs/TECHDEBT-AND-SECURITY.md` (v1.2), report `ONWARD-REPORT-TS1-TS5.md` a reporty N1–N16 (`docs/reports-Nx/`)

Stejný styl jako předchozí reporty: nejdřív „proč“, potom „jak“ na skutečném kódu. Všech pět položek jsou bezpečnostní rizika (B) pro nasazení podle `compose.yaml` na veřejném serveru. Kde položka nechávala rozhodnutí otevřené, kapitola ho uvádí i s důvodem. Postup aktualizace existující instance je v kap. 8.

## 1. Shrnutí

| Položka | Co projekt / uživatel dostal |
|---|---|
| **TS6** Limity a kvóty | Limity podle adresy berou IPv6 po sítích /64 a IPv4 zapsanou jako IPv6 jako IPv4. Plné počítadlo vytlačí klíč s nejméně pokusy, ne nejstarší, takže záplava nových adres počítadla útočníka nesmaže. Přihlášený uživatel má limit 600 požadavků za minutu na všech trasách s přihlášením. Účet má kvóty na projekty, oddíly, úkoly, úkoly v projektu a velikost poznámek (403 `QUOTA_EXCEEDED`). Všechny limity mají jedno počítadlo místo `@fastify/rate-limit` a 429 posílá `Retry-After`. |
| **TS7** Přihlášení na serveru | Přihlášení je záznam v kolekci `sessions` a cookie nese jen jeho id. Odhlášení zneplatní i zkopírovanou cookie. Stránka Účet ukazuje přihlášená zařízení (prohlížeč, systém, poslední aktivita) a odhlásí každé zvlášť. Klíč cookie jde rotovat bez odhlášení uživatelů. Cookie z doby před TS7 se při prvním požadavku vymění, takže po nasazení se nikdo nemusí znovu přihlašovat. |
| **TS8** MongoDB s přihlášením | `--keyFile` zapíná přístupová práva. Uživatelé `root`, `onward` (jen `readWrite` na `onward`) a `backup` (role `backup`) mají hesla z Docker secrets (`npm run secrets`). Healthcheck je idempotentně založí na novém i na starém svazku. Záloha čte jako `backup`, obnova běží s heslem `root` jen na jeden běh. Testy API běží proti MongoDB s přihlášením. |
| **TS9** CSRF | Změnové požadavky (vše kromě GET/HEAD/OPTIONS) projdou jen se `Sec-Fetch-Site: same-origin`/`none`, bez ní jen s `Origin` rovným `Host`. Jiný druh těla než JSON vrací 415. |
| **TS10** Dodavatelský řetězec | Akce v CI jsou připnuté SHA a základní image digestem (i `mongo` v compose). Přibyl Dependabot (npm, actions, docker, docker-compose). Job `checks` spouští `npm audit --omit=dev --audit-level=high`, job `images` skenuje každý image Trivy před publikováním. Caddy běží jako uživatel `caddy` (10001). |

| Kontrola | Výsledek |
|---|---|
| Unit testy domény | 261/261 (beze změny) |
| Integrační testy API (skutečná MongoDB s přihlášením) | 132/132 (42 nových: TS6 19, TS7 16, TS9 7; `backup.test.js` rozšířený o TS8) |
| Komponentové testy FE | 144/144 (1 nový: seznam zařízení; 2 upravené kvůli načítání `/api/auth/sessions`) |
| E2E v prohlížeči | 38/38 (2 nové: TS7 seznam a odhlášení zařízení, TS9 požadavek z cizího webu) nad vývojovou MongoDB s přihlášením |
| ESLint, `prettier --check .`, build webu | čisté |
| `npm audit --omit=dev --audit-level=high` | 0 zranitelností |
| actionlint, shellcheck (`ops/**/*.sh`), `docker compose config` | bez nálezů |
| Ručně v Dockeru | MongoDB: nový svazek i svazek bez uživatelů z doby před TS8; Caddy jako uživatel 10001 včetně převodu starého svazku `caddy-data` (kap. 5 a 6) |

## 2. TS6 — limity pokusů a kvóty

### 2.1 Klíč klienta

`clientKey(ip)` v `apps/api/src/http/attempts.js` je jediné místo, které z adresy dělá klíč limitu:

| `request.ip` | Klíč | Proč |
|---|---|---|
| `203.0.113.7` | `203.0.113.7` | IPv4 beze změny |
| `::ffff:203.0.113.7`, `::ffff:cb00:7107` | `203.0.113.7` | IPv4 na dual-stack socketu. Bez převodu by všichni IPv4 klienti spadli do jedné „sítě“ `::ffff:0:0/64` a jeden útočník by zablokoval všechny. |
| `2001:db8:1:2:aaaa:…` | `2001:db8:1:2::/64` | Klient s IPv6 má typicky celou /64 (2^64 adres). |
| `fe80::1%eth0`, `64:ff9b::192.0.2.33` | `fe80:0:0:0::/64`, `64:ff9b:0:0::/64` | Zóna se zahodí, IPv4 na konci se rozvine. |

Klíčem se řídí limit přihlášení na klienta (5 × `LOGIN_RATE_LIMIT` za 15 min), na dvojici klient + e-mail (`LOGIN_RATE_LIMIT`) i registrace (`REGISTER_RATE_LIMIT` za hodinu).

### 2.2 Počítadlo, které záplava nevymaže

`attemptLimiter` dřív při 10 000 klíčích zahodil nejstarší. Útočník s mnoha adresami tak mohl vytlačit počítadlo, které ho blokovalo. Teď je pořadí v `Map` pořadím začátku okna (obnovené okno se vkládá znovu na konec) a při plné paměti:

1. zmizí prošlá okna od začátku `Map` (levné, jsou seřazená),
2. když je pořád plno, ustoupí klíč s **nejméně pokusy** (při shodě nejstarší).

Záplava nových klíčů (každý má jeden pokus) tak vytlačuje hlavně sama sebe. Počítadlo blízko limitu nebo nad ním zůstane. Aby ho útočník vytlačil, musel by všem ostatním klíčům dát víc pokusů, než kolik by smazáním získal. Hledání nejmenšího je O(n) jen při plné paměti, vedle hashe hesla (argon2) je zanedbatelné. Test `limits.test.js` zaplaví počítadlo se třemi místy stovkou klíčů a ověří, že blokovaný klíč zůstal.

### 2.3 Limit přihlášeného uživatele a jeden pomocník

| Limit | Kde | Hodnota |
|---|---|---|
| všechny trasy s `requireUser` | `plugins/auth.js`, hned po ověření přihlášení | `USER_RATE_LIMIT`, výchozí 600 / min na uživatele |
| hledání | `app.userLimit({ max: 120, windowMs: 60 s })` | beze změny |
| import | `app.userLimit({ max: 20, windowMs: 1 h })` | beze změny |
| změna hesla + smazání účtu | jedno sdílené `app.userLimit` | `LOGIN_RATE_LIMIT` za 15 min (dřív dvě oddělená počítadla) |

`keyGenerator` ``user:${session userId ?? ip}`` byl třikrát. Po TS7 cookie `userId` nenese a limit z `@fastify/rate-limit` běží před `requireUser`, takže by uživatele neznal. **Rozhodnutí:** `@fastify/rate-limit` je pryč a všechny limity používají `attemptLimiter`: nepřihlášené podle `clientKey`, přihlášené podle `request.userId` (`app.userLimit` vrací preHandler za `requireUser`). Zmizela tím i druhá implementace limitů a jedna závislost (TS10). 429 zůstává `RATE_LIMITED` a nově posílá `Retry-After` (sekundy do konce okna).

### 2.4 Kvóty

| Kvóta | Proměnná | Výchozí | Proč tato hodnota |
|---|---|---|---|
| projekty | `QUOTA_PROJECTS` | 1 000 | aktivní i archivované |
| oddíly | `QUOTA_SECTIONS` | 10 000 | oddíly jsou také dokumenty, bez kvóty by šly založit po milionech |
| úkoly | `QUOTA_TASKS` | 50 000 | |
| úkoly v projektu | `QUOTA_TASKS_PER_PROJECT` | 5 000 | každý příkaz načítá celý projekt (TS14); import dovolí 5 000 úkolů na soubor, projekt z jednoho importu se tedy vejde |
| poznámky celkem | `QUOTA_NOTES_MB` | 50 MiB | součet `note` v bajtech UTF-8 |

**Kde se počítá.** Úplný počet by stál dotaz při každé změně (součet poznámek = projít všechny úkoly). Místo toho má uživatel počítadla `users.usage = { projects, sections, tasks, noteBytes }` a mění je ve stejné transakci jako data (`db/usage.js`):

- `writeChanges` (všechny příkazy, obnovení z koše a import) spočítá rozdíl z před-obrazu (`state`) a nových verzí dokumentů. Před zápisem ověří kvótu úkolů v projektu (stav obsahuje všechny úkoly dotčených projektů) a po zápisu přičte rozdíl (`$inc`) a ověří kvóty účtu. Překročení vyhodí `QUOTA_EXCEEDED` a celá transakce se zruší.
- „Zpět“ obnovuje dokumenty mimo `writeChanges`. `findOneAndReplace` / `findOneAndDelete` vrátí předchozí podobu bez dotazu navíc, takže počítadla sedí i po vrácení.
- Kontroluje se jen to, co roste. Smazat a zkrátit poznámku jde vždy, i když je účet nad kvótou (třeba po jejím snížení).
- Účet bez `usage` (všechny účty z doby před TS6) se při první změně změří celý (`measureUsage`, `countDocuments` + `$strLenBytes`). Transakce už vidí vlastní zápis, takže měření změnu obsahuje. Souběžné první změny kolidují na dokumentu uživatele a `withTransaction` jednu zopakuje.
- Kvóta úkolů v projektu hlídá jen projekty, do kterých úkoly přibývají: nový úkol, přesun z jiného projektu, obnovení, import. Přesun uvnitř plného projektu projde.

Chyba nese `issues: [{ quota, limit, projectId? }]`. Klient ukáže obecnou větu s řešením („Smažte, co už nepotřebujete, nebo požádejte správce serveru o vyšší limit“). Optimistická změna se jako u každé jiné chyby vrátí.

## 3. TS7 — přihlášení jako záznam na serveru

### 3.1 Kolekce `sessions`

```json
{
  "_id": "3f0c…",
  "userId": "…",
  "browser": "Firefox",
  "os": "Linux",
  "createdAt": { "$date": "2026-12-05T21:30:00Z" },
  "lastSeenAt": { "$date": "2026-12-05T21:42:00Z" },
  "expiresAt": { "$date": "2027-01-04T21:30:00Z" }
}
```

- **Cookie** nese jen `sid`. Je šifrovaná klíčem serveru, takže id nejde podvrhnout. Uniklý klíč sám o sobě nestačí: bez platného záznamu v DB je cookie k ničemu.
- **`requireUser`** udělá jeden dotaz do `sessions` místo dosavadního dotazu do `users`, cena se tedy nezměnila. Chybějící záznam vrací 401 `SESSION_REVOKED` (TS3: klient smaže data v zařízení) a cookie se smaže.
- **`lastSeenAt`** se zapisuje nejvýš jednou za 5 minut, ne při každém požadavku.
- **`expiresAt`** odpovídá platnosti cookie (30 dní od přihlášení, cookie se neprodlužuje). TTL index záznam potom smaže.
- **Zařízení** popisuje `security/device.js`: jen prohlížeč a systém z `User-Agent`. Celý řetězec se neukládá, je to údaj navíc, který jde použít k identifikaci. IP adresa se neukládá ze stejného důvodu.

| Akce | Co se stane se záznamy |
|---|---|
| přihlášení, registrace | nový záznam, cookie dostane jeho id (`session.regenerate()` zahodí obsah předchozí cookie) |
| `POST /api/auth/logout` | smaže se záznam tohoto zařízení, kopie cookie přestane platit |
| `GET /api/auth/sessions` | seznam: toto zařízení první, ostatní od naposledy aktivního |
| `DELETE /api/auth/sessions/:id` | odhlásí jedno zařízení; cizí id = 404; vlastní id = odhlášení |
| `POST /api/auth/sessions/revoke`, změna hesla | smažou všechny záznamy kromě tohoto; odpověď `{ revoked: n }` |
| smazání účtu, CLI `user:create` (nové heslo) | smažou všechny záznamy uživatele (smazání účtu ve stejné transakci jako data) |

### 3.2 Cookie z doby před TS7

Starší cookie nesou `userId` a verzi přihlášení `sv` (N11). Kdyby přestaly platit, každý uživatel by po nasazení dostal 401. Klient by pak podle TS3 smazal data v zařízení i **změny čekající ve frontě offline**. Proto `upgradeLegacySession` takovou cookie přijme, pokud verze sedí s `users.sessionVersion`, založí záznam v `sessions` a v odpovědi vydá cookie nového tvaru. Změna hesla, „Odhlásit ostatní zařízení“ i CLI proto verzi dál zvyšují, aby šla odvolat i stará cookie, která ještě nebyla vyměněna. Starší cookie vyprší nejpozději 30 dní po nasazení. Potom jde tahle cesta i pole `sessionVersion` smazat (komentář v `plugins/auth.js`).

### 3.3 Rotace klíče cookie

`@fastify/secure-session` přijímá pole klíčů. Šifruje prvním, dešifruje kterýmkoli a cookie dešifrovanou starším klíčem v odpovědi přešifruje (aniž by prodloužil její platnost). `config.js` teď čte soubor klíče jako N × 32 bajtů (v `SESSION_KEY` víc klíčů oddělených čárkou):

```sh
npm run secrets -- --rotate-session-key        # [nový, dosavadní]; restart API
# … po 30 dnech (cookie starším klíčem vypršely)
npm run secrets -- --drop-previous-session-key # [nový]; restart API
```

Při podezření na únik klíče stačí rotace s okamžitým `--drop-previous-session-key`. Všichni se pak musí přihlásit znovu, ale díky záznamům v `sessions` útočník s ukradeným klíčem stejně žádnou platnou cookie nevyrobí.

### 3.4 Stránka Účet

Karta „Přihlášená zařízení“ (`features/account/Devices.jsx`) ukazuje seznam: „Firefox, Linux · Toto zařízení“, u ostatních „Naposledy aktivní 5. 12. 2026 22:42 · přihlášeno 1. 12. 2026“ a tlačítko „Odhlásit“ (přístupný název „Odhlásit Safari, iOS“). Tlačítko „Odhlásit ostatní zařízení“ zůstalo. Seznam se po odhlášení zařízení i po změně hesla načte znovu. Odhlášené zařízení se při dalším požadavku dozví `SESSION_REVOKED` a smaže svá data (TS3).

N18 (živá synchronizace) zatím neexistuje. Její položka v `ONWARD-NICE-TO-HAVES.md` teď říká, že spojení se zaregistruje pod id přihlášení a smazání záznamu ho ukončí.

## 4. TS9 — CSRF

```js
// apps/api/src/http/csrf.js (hook onRequest pro celé API)
if (SAFE_METHODS.has(request.method)) return; // GET, HEAD, OPTIONS
const site = request.headers['sec-fetch-site'];
if (site !== undefined) {
  if (site === 'same-origin' || site === 'none') return;
  throw new DomainError('CROSS_SITE'); // 403
}
const origin = request.headers.origin;
if (origin === undefined) return; // curl, CLI, testy: nejde o stránku v prohlížeči
if (URL.parse(origin)?.host !== request.host) throw new DomainError('CROSS_SITE');
```

| Požadavek | Výsledek |
|---|---|
| `Sec-Fetch-Site: cross-site` (cizí web) | 403 `CROSS_SITE` |
| `Sec-Fetch-Site: same-site` (sousední subdoména pod sdílenou doménou, proti tomu `SameSite=Strict` nepomůže) | 403 |
| prohlížeč bez `Sec-Fetch-Site`, `Origin` jiného hostitele nebo `Origin: null` | 403 |
| `same-origin`, `none` (adresa zadaná uživatelem), `Origin` = `Host`, bez obou hlaviček | projde |
| GET z cizí stránky | projde (čtení nic nemění a cookie `SameSite=Strict` stejně nedorazí) |
| tělo `text/plain`, `application/x-www-form-urlencoded`, `multipart/form-data` | 415 (`removeAllContentTypeParsers`, zůstal jen parser JSON z TS2) |

Kontrola platí i pro přihlášení (login CSRF) a odhlášení. `request.host` za Caddy je původní hostitel (Caddy hlavičku `Host` předává). Ve vývoji Vite proxy mění `Host` na adresu API, ale všechny současné prohlížeče posílají `Sec-Fetch-Site`, takže záloha přes `Origin` se tam neuplatní. E2E test otevře aplikaci na `127.0.0.1` (pro prohlížeč jiný site než `localhost`) a pošle odtud `fetch` s `no-cors` a `text/plain`, tedy „simple request“ jako formulář. API vrátí 403.

## 5. TS8 — MongoDB s přihlášením

### 5.1 Služba `mongo`

| Část | Řešení | Proč |
|---|---|---|
| `--keyFile` | `ops/mongo/entrypoint.sh` při každém startu zapíše `/tmp/mongo-keyfile` (SHA-256 z hesla `root`, vlastník `mongodb`, 0400) a předá řízení oficiálnímu `docker-entrypoint.sh` | Replica set s přístupovými právy klíč vyžaduje i pro jeden uzel, jeho obsah ale u jednoho uzlu nehraje roli. Docker secret přímo použít nejde (bind mount souboru z hostitele má cizího vlastníka a práva). Do datového svazku se nic neukládá. |
| uživatelé | `root` (role `root`), `onward` (`readWrite` na `onward`), `backup` (`backup`), vše v `admin` | API nesmí nic mimo svou databázi, záloha jen číst |
| inicializace | healthcheck `mongosh --file /ops/mongo/healthcheck.js`: `rs.initiate`, pokud set neexistuje; `root` přes výjimku pro localhost; jako `root` založí nebo opraví `onward` a `backup` | Funguje stejně na novém svazku i na svazku z doby bez autentizace (data a replica set jsou, uživatelé ne), což je aktualizace každé dnešní instance. `MONGO_INITDB_ROOT_*` z oficiálního image běží jen na prázdném svazku, proto se nepoužívá. |
| zdravý stav | uzel je primární a `onward` i `backup` se přihlásí svým heslem a mají správné role | rychlá cesta po inicializaci: dvě přihlášení, ~0,4 s |
| hesla | `secrets/mongo_root_password`, `mongo_api_password`, `mongo_backup_password` (64 hex znaků, 0600), vytvoří `npm run secrets` | `mongo` dostane všechna tři, `api` jen své, `backup` jen své |

Ověřeno empiricky na `mongo:8.0`: bez uživatelů projde bez přihlášení `rs.initiate` i první `createUser`, `usersInfo` ne. Po vzniku prvního uživatele výjimka pro localhost končí. Ze sousedního kontejneru bez hesla vrací `find`, `aggregate` i `replSetGetStatus` „requires authentication“.

Změněné heslo `onward` nebo `backup` (soubor v `secrets/`) se do databáze promítne při dalším restartu `mongo`. Heslo `root` se po prvním startu mění jen ručně (`db.changeUserPassword`), jinak healthcheck selže.

### 5.2 Připojení

- **API:** `MONGO_URL=mongodb://onward@mongo:27017/onward?directConnection=true&authSource=admin` bez hesla a `MONGO_PASSWORD_FILE=/run/secrets/mongo_api_password`. `readMongoUrl()` v `config.js` doplní heslo (URL-encoded), pokud adresa má uživatele a nemá heslo. Ve vývoji je výchozí soubor `secrets/mongo_api_password`, stejně jako u klíče cookie. Adresa bez uživatele znamená připojení bez přihlášení. Heslo tak není v proměnných prostředí ani v `.env`. **Rozhodnutí:** položka navrhovala `MONGO_URL` celé ze secretu. Takhle má každé heslo jediný soubor, ze kterého čte MongoDB (založení uživatele) i klient.
- **Záloha:** `backup.sh` bere uživatele z `MONGO_URL` a heslo z `MONGO_PASSWORD_FILE`. Do `mongodump` ho předá dočasným souborem `--config` (0600, smaže se při ukončení), takže heslo není vidět v `ps`.
- **Obnova** potřebuje roli `restore`, kterou `backup` záměrně nemá (ukradený kontejner zálohy by jinak mohl data přepsat). Heslo `root` se do služby připojí jen na jeden běh:

```sh
docker compose stop api
docker compose run --rm --no-deps \
  -v ./secrets/mongo_root_password:/run/secrets/mongo_root_password:ro \
  -v ./onward-backup.key:/key.txt:ro \
  -e MONGO_RESTORE_PASSWORD_FILE=/run/secrets/mongo_root_password \
  backup restore --identity /key.txt /backup/onward-….archive.gz.age
docker compose start api
```

Bez `MONGO_RESTORE_PASSWORD_FILE` a s uživatelem bez hesla v `MONGO_URL` skončí `restore` kódem 2 s nápovědou. `--quiet` u `mongorestore` zmizel, protože s ním chyba oprávnění nevypsala nic.

### 5.3 Vývoj, E2E a testy

- `compose.dev.yaml` nastaví `MONGO_APP_DATABASES=onward,onward_e2e`. Jen vývojová MongoDB tak dá uživateli `onward` zápis i do `onward_e2e`, nad kterou běží E2E, a E2E se připojuje jako `onward`, ne jako `root`. Healthcheck porovnává role, takže přepínání mezi konfiguracemi se srovná samo.
- `npm run secrets` nahradil `npm run session-key` (CI krok `e2e`, `.env.example`). Vytvoří jen chybějící soubory, nic nepřepíše.
- Testcontainers (`global-setup.js`) spouští MongoDB s uživatelem `root` a náhodným heslem (kontejner si `--keyFile` přidá sám). Testy API se tedy připojují s přihlášením (`testDbUrl()` v `helpers.js`). Uživatele `onward` a `backup` testy nezakládají přes healthcheck, ten ověřily ruční běhy v compose (5.1).
- `backup.test.js` zálohuje jako `backup` přes `MONGO_PASSWORD_FILE` a obnovuje s heslem `root`. Nově ověřuje, že obnova jako `backup` selže na oprávnění, že obnova bez souboru s heslem skončí kódem 2 a že špatné heslo selže bez vypsání hesla.

## 6. TS10 — dodavatelský řetězec

### 6.1 Připnutí

| Co | Připnuto na |
|---|---|
| `actions/checkout` | v5.1.0 `fbc6f399…` |
| `actions/setup-node` | v5.0.0 `a0853c24…` |
| `actions/upload-artifact` | v4.6.2 `ea165f8d…` |
| `docker/setup-buildx-action`, `login-action`, `metadata-action`, `build-push-action` | v3.12.0, v3.7.0, v5.10.0, v6.19.2 |
| `aquasecurity/trivy-action` | v0.36.0 `ed142fd0…` (vydání po kompromitaci z března 2026, CVE-2026-33634, postihla 0.0.1–0.34.2) |
| `node:24-alpine` (`apps/api`, build `apps/web`) | `@sha256:c20202e3…` |
| `caddy:2-alpine` | `@sha256:003a9780…` |
| `mongo:8.0` (`compose.yaml`, základ `ops/backup`) | `@sha256:9441accd…` |

SHA a digesty jsou zjištěné z GitHubu (`git ls-remote`, anotované tagy dereferencované) a z registru (`docker buildx imagetools inspect`, index pro všechny architektury). Tag zůstává v komentáři nebo před `@`, aby šlo poznat verzi. Novější hlavní verze akcí (např. checkout v7) přijdou jako PR od Dependabotu.

### 6.2 Dependabot, audit a sken

- `.github/dependabot.yml`: týdně ekosystémy `npm` (kořen, workspaces), `github-actions`, `docker` (`apps/api`, `apps/web`, `ops/backup`) a `docker-compose` (digest `mongo` v `compose.yaml`). Minor a patch jsou v jedné PR na ekosystém, major zvlášť. Bezpečnostní aktualizace skupiny nemají, chodí hned a samostatně.
- `checks`: `npm audit --omit=dev --audit-level=high`, dnes 0 nálezů. Celý `npm audit` dál hlásí 9 středních zranitelností ve vývojovém a build řetězci (`glob` / `minimatch` přes `archiver` z `testcontainers` a přes `workbox-build` z `vite-plugin-pwa`). `npm audit fix` bez `--force` nic nezmění. `--force` by `vite-plugin-pwa` vrátil z 2.0.0 na 1.1.0, proto se nepoužil. Opravu přinese Dependabot, až ji vydají správci balíčků.
- `images`: image se nejdřív sestaví lokálně (`load: true`, tag `onward-<image>:scan`) a Trivy ho prověří (`CRITICAL,HIGH`, `ignore-unfixed`, `exit-code: 1`). Teprve potom ho build-push z cache publikuje. Image se zranitelností, která má opravu, se tak do GHCR nedostane.

### 6.3 Caddy bez roota

Binárka v oficiálním image má `cap_net_bind_service`, takže porty 80 a 443 otevře i neprivilegovaný uživatel. `apps/web/Dockerfile` založí uživatele `caddy` s pevným UID/GID 10001, předá mu `/data` (certifikáty, ACME účet) a `/config` a přepne se na něj. Ověřeno na sestaveném image: `id` = `uid=10001(caddy)`, `https://localhost` vrací 200 s CSP a funguje i s `--cap-drop ALL --cap-add NET_BIND_SERVICE`.

**Existující svazek `caddy-data`** patří rootovi a nový image na něm skončil `permission denied` u kořenového certifikátu. Jednou před spuštěním nového image (kap. 8):

```sh
docker compose run --rm --user root --entrypoint chown web -R 10001:10001 /data
```

Ověřeno na svazku naplněném starým image: po převodu nový image servíruje HTTPS z původních certifikátů.

## 7. Testy

| Úroveň | Soubor | Co hlídá |
|---|---|---|
| API | `limits.test.js` | TS6: `clientKey` pro IPv4, IPv4 zapsanou jako IPv6, IPv6 včetně zóny a vložené IPv4; počítadlo po záplavě nových klíčů drží blokovaný klíč a uvolní prošlá okna; registrace z jedné /64 sdílí limit, jiná /64 a jiná IPv4 ne; přihlášení: limit na síť i na síť + e-mail; limit přihlášeného uživatele přes různé trasy s `Retry-After`, druhý uživatel neomezen |
| API | `quotas.test.js` | TS6: projekty (po smazání jde založit znovu), úkoly v projektu (nový i přesun z jiného projektu; přesun uvnitř projde), úkoly celkem, poznámky v bajtech UTF-8, smazání nad kvótou, „Zpět“ vrátí počítadla, import a obnovení z koše nad kvótou nic nezapíšou, účet bez `usage` se změří; počítadla = `measureUsage` |
| API | `sessions.test.js` | TS7: odhlášení zneplatní kopii cookie; seznam zařízení (pořadí, prohlížeč, systém) a odhlášení jednoho; cizí zařízení 404; odhlášení ostatních a změna hesla; smazání účtu smaže záznamy; výměna cookie z doby před TS7 a odvolaná stará cookie; popis zařízení z `User-Agent`; rotace klíče (starý dešifruje a přešifruje, po odebrání neplatí); klíče ze souboru i z `SESSION_KEY` |
| API | `csrf.test.js` | TS9: kap. 4 (tabulka), i pro DELETE, přihlášení a odhlášení |
| API | `backup.test.js` | TS8: kap. 5.3 |
| komponentové | `AccountPage.test.jsx` | TS7: seznam zařízení, toto zařízení bez tlačítka, odhlášení jednoho s toastem a novým načtením seznamu |
| E2E | `accounts.spec.js` | TS7: dva prohlížeče, seznam na stránce Účet (axe bez nálezů), odhlášení telefonu, telefon po obnovení stránky na přihlášení |
| E2E | `security.spec.js` | TS9: `fetch` z `127.0.0.1` na `localhost` → 403 |

## 8. Postup aktualizace existující instance

1. `git pull`, potom `npm run secrets`. Doplní hesla MongoDB, klíč cookie nechá.
2. `docker compose run --rm --user root --entrypoint chown web -R 10001:10001 /data` (TS10, svazek `caddy-data`). Na nové instanci to není potřeba.
3. `docker compose up -d --build`. `mongo` se vytvoří znovu se stejným svazkem a jeho healthcheck založí uživatele. `api` a `backup` startují, až když je `mongo` zdravá.
4. Přihlášení uživatelé zůstanou přihlášení (cookie se vymění, 3.2).
5. Vývoj: `npm run secrets`, `npm run db:up`. V `.env` `MONGO_URL=mongodb://onward@localhost:27017/onward?directConnection=true&authSource=admin` (`.env.example`).

Soubory v `secrets/` musí na hostiteli číst uživatel s UID 1000, pod kterým běží API (`USER node`). Stejné omezení už platilo pro `session_key`.

## 9. Omezení

- **Limity jsou v paměti procesu.** Platí jen s jednou instancí API (stejné omezení jako N18) a restart je vynuluje. Útočník s mnoha sítěmi /64 (z /48 jich má 65 536) dostane limit za každou zvlášť. Limit na účet bez ohledu na adresu (NIST: nejvýš 100 neúspěšných pokusů po sobě) projekt nemá, protože by útočníkovi dovolil zamknout cizí účet.
- **Kvóty nehlídají `ops`.** Před-obrazy operací (24 h, smazání 30 dní) omezuje jen limit požadavků a TTL. Velký před-obraz řeší TS13.
- **Počítadla `usage`** se mění jen cestami API. Ruční zásah do databáze (nebo obnova zálohy jednoho účtu, kterou projekt nemá) je rozladí. Opravit je jde smazáním `users.usage`, při další změně se účet změří znovu. Uživatel své využití ani kvóty nevidí, chyba říká jen, že narazil na limit.
- **TS7:** id přihlášení je v seznamu zařízení vidět. Útočníkovi ale bez klíče serveru k ničemu není. Cookie se neprodlužuje: po 30 dnech od přihlášení je potřeba se přihlásit znovu (stejně jako dřív). Popis zařízení je jen tak dobrý jako `User-Agent`: iPadOS se hlásí jako macOS a prohlížeče, které se vydávají za Chrome, se ukážou jako Chrome. Výměna cookie z doby před TS7 je přechodná a po 30 dnech od nasazení jde odstranit (3.2).
- **TS9:** prohlížeč bez `Sec-Fetch-Site` za proxy, která mění `Host` (vývojová Vite proxy), by změnové požadavky odmítl. Současné prohlížeče tu hlavičku posílají (Chrome 76+, Firefox 90+, Safari 16.4+).
- **TS8:** heslo `root` po prvním startu změní jen ruční `db.changeUserPassword`. Testcontainers testuje připojení s přihlášením jako `root`, ne zakládání uživatelů healthcheckem; to ověřily ruční běhy v compose. Pokud server sdílí síť Dockeru s dalšími službami, chrání data teď heslo, ale síťově je MongoDB dál dostupná (oddělení sítí projekt neřeší).
- **TS10:** krok Trivy v CI nebyl spuštěn (GitHub Actions podle reportu N12–N13 zatím neběželo). Digesty zastarávají, dokud Dependabot nenavrhne nové. Testcontainers používá tag `mongo:8.0` bez digestu (testy mají běžet na aktuální 8.0). Kontejner `backup` dál běží jako root (TS5).
- **Bez auditních logů:** neúspěšná přihlášení, 403 `CROSS_SITE`, 429 ani odvolání zařízení se zvlášť nelogují (TS12).

## 10. Kudy do kódu

| Soubor | Obsah |
|---|---|
| `apps/api/src/http/attempts.js` | TS6: `attemptLimiter` (vytlačení podle počtu pokusů, `retryAfter`), `clientKey` (IPv6 /64) |
| `apps/api/src/db/usage.js` | TS6: výchozí kvóty, `usageDelta`, `assertProjectTaskQuota`, `applyUsage`, `measureUsage` |
| `apps/api/src/db/run-command.js`, `db/transfer.js`, `db/undo.js` | TS6: kvóty a počítadla v `writeChanges` a ve „Zpět“ |
| `apps/api/src/plugins/auth.js` | TS7: `requireUser` nad `sessions`, výměna starší cookie, `signIn`; TS6: limit přihlášeného uživatele, `app.userLimit` |
| `apps/api/src/routes/auth.js` | TS6: limity přihlášení a registrace; TS7: odhlášení, seznam a odhlášení zařízení |
| `apps/api/src/security/device.js` | TS7: prohlížeč a systém z `User-Agent` |
| `apps/api/src/http/csrf.js`, `app.js` | TS9: hook `onRequest`, jen parser JSON; TS6: `app.quotas` |
| `apps/api/src/http/errors.js`, `packages/domain/src/errors.js` | `QUOTA_EXCEEDED`, `CROSS_SITE` (403), `Retry-After` |
| `apps/api/src/config.js` | TS6: `USER_RATE_LIMIT`, `QUOTA_*`; TS7: víc klíčů cookie; TS8: `readMongoUrl` |
| `apps/api/src/db/mongo.js`, `cli/create-user.js` | TS7: indexy `sessions`, CLI smaže přihlášení |
| `apps/web/src/features/account/Devices.jsx`, `AccountPage.jsx`, `api/queries.js`, `i18n/messages/*.js` | TS7: seznam zařízení; texty chyb `QUOTA_EXCEEDED`, `CROSS_SITE` |
| `scripts/secrets.js` | TS7, TS8: tajné soubory, rotace klíče cookie |
| `ops/mongo/entrypoint.sh`, `ops/mongo/healthcheck.js` | TS8: keyFile, inicializace a kontrola uživatelů |
| `ops/backup/backup.sh`, `restore.sh` | TS8: hesla přes dočasný `--config`, obnova s heslem `root` |
| `compose.yaml`, `compose.dev.yaml`, `.env.example` | TS8: secrets a uživatelé; TS6: proměnné limitů a kvót; TS10: digest `mongo` |
| `apps/api/test/global-setup.js`, `helpers.js` | TS8: Testcontainers s přihlášením |
| `.github/workflows/ci.yml`, `.github/dependabot.yml` | TS10: SHA, audit, Trivy, Dependabot; `npm run secrets` |
| `apps/api/Dockerfile`, `apps/web/Dockerfile`, `ops/backup/Dockerfile` | TS10: digesty, Caddy jako `caddy` (10001) |
| `playwright.config.js`, `e2e/global-setup.js` | TS8: E2E jako `onward`; TS6: vyšší `USER_RATE_LIMIT` (všechny testy sdílí jeden účet); TS7: úklid `sessions` |
