# Nasazení Onward (STAGE a PROD)

Návod popisuje nasazení podle `compose.yaml` v tomto repozitáři. Stack běží na **jednom serveru**:

| Služba | Co dělá | Ven publikuje |
|---|---|---|
| `web` | Caddy: HTTPS (automatický certifikát Let's Encrypt), statika SPA, reverse proxy `/api` | TCP 80, 443 |
| `api` | Fastify API, migrace dat a indexy při startu | nic |
| `mongo` | MongoDB 8.0, replica set s jedním uzlem, přihlášení heslem | nic |
| `backup` | denní `mongodump`, šifrování age, kopie mimo server přes rclone | nic |
| `backup-permissions` | jednorázová příprava složky záloh, po doběhnutí skončí | nic |

Podrobnosti k provozu jsou v [architektuře, kap. 6.3](docs/ONWARD-ARCHITEKTURA.md#63-provoz). Postup obnovy je v kapitole [Ochrana a obnova serverových záloh](docs/ONWARD-ARCHITEKTURA.md#ochrana-a-obnova-serverových-záloh). Všechny proměnné popisuje [`.env.example`](.env.example).

## 1. Dvě prostředí

```mermaid
flowchart LR
  PR[Pull request] --> CI[CI: lint, testy, E2E, smoke, Trivy]
  CI --> main[merge do main]
  main --> STAGE[STAGE: nasadit commit]
  STAGE --> check[ověření na STAGE]
  check --> PROD[PROD: nasadit tentýž commit]
```

- **Na PROD jde jen commit, který prošel CI a byl nasazený a ověřený na STAGE.** Pro vydání se hodí git tag (např. `v1.0.0`) na tomto commitu.
- **Každé prostředí má vlastní server.** `compose.yaml` publikuje porty 80 a 443 a má pevné jméno projektu `onward`, takže na jednom hostiteli běží nejvýš jeden stack.
- **Každé prostředí má vlastní tajemství, klíč age, úložiště záloh i monitoring.** Nic z toho se mezi STAGE a PROD nekopíruje.
- **STAGE nepracuje s ostrými daty.** Kopie produkčních záloh na STAGE by přenesla osobní údaje uživatelů. Zkoušku obnovy PROD dělejte do kandidátní databáze na PROD (viz kap. 7) nebo na izolovaném dočasném stroji, který potom smažete.

| Nastavení | STAGE | PROD |
|---|---|---|
| Doména (`DOMAIN`) | např. `stage.onward.example.cz` | např. `onward.example.cz` |
| Registrace | `REGISTRATION_CODE=…` (testeři s kódem) | `closed` (účty přes CLI), případně kód pozvánky |
| Data | jen testovací | ostrá |
| `BACKUP_KEEP_DAYS` | 7 | 14 nebo víc |
| Šifrování záloh (`BACKUP_AGE_RECIPIENTS`) | vlastní klíč STAGE | vlastní klíč PROD, soukromá část jen offline |
| Kopie mimo server (`BACKUP_RCLONE_REMOTE`) | samostatný bucket (nebo jen lokální zálohy) | samostatný bucket s pravidlem životního cyklu nebo object lock |
| Monitoring | vlastní kontroly, stačí méně přísné upozornění | vlastní kontroly, upozornění okamžitě |
| Limity paměti a kvóty | stejné jako PROD (shoda prostředí) | výchozí z `compose.yaml` / `.env.example` |
| Přístup přes SSH | správci, případně vývojáři | jen správci |

## 2. Co je potřeba

### Server

| Parametr | STAGE | PROD |
|---|---|---|
| Architektura | x86_64 (amd64) | x86_64 (amd64) |
| CPU | 2 vCPU | 2 vCPU, s rezervou 4 |
| RAM | 4 GB | 4 GB, s rezervou 8 GB |
| Disk (SSD) | 40 GB | 80 GB |
| Systém | Ubuntu 24.04 LTS nebo Debian 12 | stejný jako STAGE |
| Síť | veřejná IPv4 (IPv6 doporučeno) | veřejná IPv4 (IPv6 doporučeno) |

Proč takto:

- **Paměť:** limity kontejnerů dávají dohromady asi 2,5 GB (MongoDB 1 GB, API 768 MB, záloha 512 MB, web 256 MB). K tomu patří systém a build image na serveru (`vite build`), proto 4 GB jako minimum.
- **x86_64:** CI sestavuje a testuje image jen pro amd64.
- **CPU s instrukcemi AVX:** MongoDB 8.0 je na x86_64 vyžaduje. Některé levné VPS je virtuálnímu CPU nezpřístupní. Před nasazením ověřte `grep -c avx /proc/cpuinfo` (výsledek musí být větší než 0).
- **Virtualizace KVM (plnohodnotné VM):** kontejnerové VPS (OpenVZ, LXC) často nedovolí Docker s potřebnými volbami (`read_only`, `cap_drop`, `tmpfs`, `pids_limit`).
- **Disk:** data MongoDB, lokální zálohy za `BACKUP_KEEP_DAYS` dní, image a build cache Dockeru. Obsazení sledujte; kvóty účtů (`QUOTA_*`) omezují růst dat jednoho uživatele.

### Software na serveru

- **Docker Engine a plugin Docker Compose v2.24 nebo novější** (`compose.yaml` používá `env_file` s `required: false`). Repozitář je ověřený s Compose 5.8.
- **git** pro stažení repozitáře.
- **Node.js 24** (`.nvmrc`) jen pro `npm run secrets`. Bez Node na serveru lze tentýž skript spustit v kontejneru (kap. 4, krok 4).
- **Synchronizace času** (`systemd-timesyncd` nebo `chrony`). API ověřuje platnost klíčů příkazů a přihlášení podle času serveru.
- **Automatické bezpečnostní aktualizace systému** (`unattended-upgrades`).

### Mimo server

| Co | K čemu |
|---|---|
| Doména a DNS | záznam A (a AAAA) pro každé prostředí směřující na jeho server |
| Úložiště pro zálohy (S3 kompatibilní nebo SFTP) | kopie šifrovaných archivů mimo server (rclone) |
| Klíčový pár age | šifrování záloh; soukromý klíč uložený offline mimo server |
| Monitoring s pingy (healthchecks.io a podobné) | `BACKUP_PING_URL` a `MONITOR_PING_URL` |
| Externí kontrola dostupnosti | `https://<DOMAIN>/api/health` musí vracet `{"ok":true}` |
| Správce hesel nebo trezor | kopie `secrets/` a soukromého klíče age |
| Zásady ochrany osobních údajů | před otevřením PROD veřejnosti; aplikace ukládá e-maily a obsah úkolů, zálohy drží data i smazaných účtů po `BACKUP_KEEP_DAYS` |

## 3. Vhodní poskytovatelé

Stack potřebuje obyčejný virtuální server s Dockerem, trvalým diskem a veřejnými porty 80/443. Ceny a nabídky se mění, proto zde nejsou. Před objednáním projděte kontrolní seznam v kap. 2.

### Server (VPS / cloudová VM)

| Poskytovatel | Proč se hodí | Na co pozor |
|---|---|---|
| **Hetzner Cloud** (DE, FI) | KVM VM, cloudový firewall, snapshoty, IPv4 i IPv6, data v EU, nízká cena | volit řadu x86 (ne ARM „CAX“), CI image jsou jen amd64 |
| **OVHcloud VPS** (FR, DE, PL) | data v EU, ochrana proti DDoS v ceně | firewall nastavit explicitně; ověřit AVX u nejlevnějších tarifů |
| **Scaleway Instances** (FR, NL, PL) | data v EU, u stejného poskytovatele i objektové úložiště | objektové úložiště pro zálohy volit u jiného poskytovatele (níže) |
| **DigitalOcean Droplets** (Frankfurt, Amsterdam) | jednoduchá správa, cloudový firewall, snapshoty | dražší při stejném výkonu |
| **Český poskytovatel VPS** | data v ČR, česká podpora | vyžadovat KVM, AVX, možnost snapshotů a IPv6 |

### Kopie záloh mimo server

Úložiště záloh mějte **u jiného poskytovatele než server**. Výpadek, chyba nebo zrušení účtu pak nezasáhne data i zálohy najednou.

| Služba | Poznámka |
|---|---|
| **Backblaze B2** | rozhraní S3; příklad konfigurace je přímo v `.env.example` |
| **Hetzner Storage Box** | SFTP; rclone ho podporuje |
| **Wasabi, Scaleway Object Storage, AWS S3** | rozhraní S3; podle služby je k dispozici object lock nebo pravidla životního cyklu |

Klíč pro rclone stačí s právem zápisu. Nastavte pak `BACKUP_RCLONE_PRUNE=false` v `secrets/backup.env` a staré kopie nechte mazat pravidlo životního cyklu bucketu se stejnou lhůtou. Ukradený klíč ze serveru tak zálohy nesmaže.

### DNS a monitoring

- **DNS:** stačí DNS registrátora. Při použití Cloudflare nechte záznamy **jen v režimu DNS** (bez proxy). Caddy za cizí proxy by viděl adresy proxy místo adres klientů (limity pokusů o přihlášení by pak sdíleli všichni uživatelé) a proxy by přidala vlastní časové limity spojení.
- **Monitoring:** healthchecks.io (formát `<url>`, `<url>/start`, `<url>/fail`, který používají `backup.sh` i `ops/monitor/check.sh`). Dostupnost hlídejte zvenku, např. UptimeRobot, Better Stack nebo Uptime Kuma na jiném stroji.

### Co se nehodí

- **Statické a serverless hostingy** (Vercel, Netlify, Cloudflare Pages): API drží dlouhá spojení SSE a potřebuje vlastní MongoDB.
- **PaaS bez Docker Compose** (Render, Railway, Fly.io, Heroku): vyžadovaly by přepracování secrets souborů, omezení kontejnerů, MongoDB s klíčem replica setu a služby záloh. V repozitáři to připravené není.
- **Sdílený webhosting** a **kontejnerová VPS bez KVM**.
- **MongoDB Atlas** místo služby `mongo`: transakce i change streams podporuje, ale zakládání uživatelů, záloha a obnova v `ops/` počítají s vlastní instancí. Bez úprav se nepoužije.

## 4. První nasazení (stejně pro STAGE i PROD)

Příkazy počítají s uživatelem `onward` a adresářem `/srv/onward`. Proměnná `DOMAIN` je doména prostředí.

1. **Server a přístup**
   - Přihlášení přes SSH jen klíčem, zakázané heslo i přihlášení roota.
   - Neprivilegovaný uživatel `onward` ve skupině `docker`. Členství v této skupině se rovná právům roota; dostane ho jen správce.
   - Firewall: dovnitř jen TCP 22 (ideálně z omezených adres), 80 a 443. Použijte **firewall poskytovatele**. Docker publikované porty pouští mimo pravidla `ufw`; MongoDB ani API ale `compose.yaml` nepublikuje.
2. **DNS:** záznam A (a AAAA) pro `DOMAIN` na IP serveru. Musí platit dřív, než se poprvé spustí `web`; Caddy hned žádá o certifikát přes porty 80/443.
3. **Kód**

   ```sh
   sudo mkdir -p /srv/onward && sudo chown onward: /srv/onward
   git clone <url-repozitáře> /srv/onward && cd /srv/onward
   git checkout <tag-nebo-commit>
   ```

4. **Tajemství** (jako uživatel `onward`, ne root):

   ```sh
   npm run secrets
   # bez Node.js na serveru:
   docker run --rm --user "$(id -u):$(id -g)" -v "$PWD":/app -w /app node:24-alpine node scripts/secrets.js
   ```

   Vznikne `secrets/` (0700) se soubory 0600: klíč cookie a hesla MongoDB `root`, `onward`, `backup`. **Kopii uložte do trezoru.** Heslo `root` je potřeba k obnově zálohy. Ztráta klíče cookie jen odhlásí všechny uživatele.

5. **Klíč pro zálohy** na jiném počítači, ne na serveru:

   ```sh
   age-keygen -o onward-<prostředí>-backup.key   # vypíše veřejný klíč age1…
   ```

   Do `.env` jde jen veřejný klíč. Soukromý patří do trezoru; bez něj zálohu neobnovíte.

6. **Úložiště záloh:** bucket a klíč s právem zápisu, přístup do `secrets/backup.env` (práva 0600). Příklad pro S3/B2 je v `.env.example`:

   ```sh
   RCLONE_CONFIG_OFFSITE_TYPE=s3
   RCLONE_CONFIG_OFFSITE_PROVIDER=Other
   RCLONE_CONFIG_OFFSITE_ENDPOINT=https://…
   RCLONE_CONFIG_OFFSITE_ACCESS_KEY_ID=…
   RCLONE_CONFIG_OFFSITE_SECRET_ACCESS_KEY=…
   BACKUP_RCLONE_PRUNE=false
   ```

7. **`.env`** vedle `compose.yaml` (práva 0600). Minimum pro PROD:

   ```sh
   DOMAIN=onward.example.cz
   ONWARD_API_UID=1000              # výstup `id -u` uživatele onward
   REGISTRATION=closed
   BACKUP_KEEP_DAYS=14
   BACKUP_AGE_RECIPIENTS=age1…
   BACKUP_RCLONE_REMOTE=offsite:onward-prod
   BACKUP_PING_URL=https://hc-ping.com/…
   ```

   Pro STAGE totéž s vlastní doménou, klíčem, bucketem a pingem, místo `REGISTRATION=closed` nastavte `REGISTRATION_CODE=…`.

   `DOMAIN` volte jako samostatný hostitel (např. `onward.example.cz`), ne holou doménu firmy. Caddy posílá HSTS s `includeSubDomains`, takže prohlížeče by rok vynucovaly HTTPS i na všech subdoménách.

8. **Spuštění:**

   ```sh
   docker compose up -d --build --wait
   curl --fail https://onward.example.cz/api/health   # {"ok":true}, bez vypnutí kontroly TLS
   ```

   Při startu API proběhnou migrace a vytvoří se indexy. Svazek `caddy-data` drží certifikát; nemažte ho, Let's Encrypt má limity na opakované vydání.

9. **První účet** (heslo se zadá bez zobrazení):

   ```sh
   docker compose exec api node apps/api/src/cli/create-user.js --email ja@example.cz
   ```

   Týž příkaz nastaví nové heslo existujícímu účtu (zapomenuté heslo) a odhlásí jeho zařízení.

   Nový účet (z registrace i z tohoto příkazu) má tarif Free se 14denní zkušební dobou placeného tarifu. Tarif nastaví správce, dokud aplikace nemá platby; platí hned a data se při přechodu nemažou:

   ```sh
   docker compose exec api node apps/api/src/cli/set-plan.js --email ja@example.cz --plan paid
   docker compose exec api node apps/api/src/cli/set-plan.js --email ja@example.cz --plan paid --until 2027-12-31
   docker compose exec api node apps/api/src/cli/set-plan.js --email ja@example.cz --plan free
   docker compose exec api node apps/api/src/cli/set-plan.js --email ja@example.cz   # jen vypíše tarif
   ```

10. **Záloha a monitoring**

    ```sh
    docker compose run --rm --no-deps backup backup --once   # první záloha hned, kód 0 = úspěch
    docker compose ps                                         # backup: healthy (healthcheck každých 10 min)
    ```

    Hlídání kontejnerů z cronu uživatele `onward` (restarty, pády, `unhealthy`):

    ```cron
    */5 * * * * cd /srv/onward && MONITOR_PING_URL=https://hc-ping.com/… ops/monitor/check.sh
    ```

    Doplňte externí kontrolu `https://<DOMAIN>/api/health`.

11. **Zkouška obnovy** podle kap. 7. Bez ní nejsou zálohy ověřené.

## 5. Aktualizace na novou verzi

Nejdřív na STAGE, po ověření stejný commit na PROD:

```sh
cd /srv/onward
git fetch --tags && git checkout <tag-nebo-commit>
docker compose run --rm --no-deps backup backup --once   # čerstvá záloha před migrací
npm run secrets                                          # doplní případně nové soubory, nic nepřepíše
docker compose up -d --build --wait
curl --fail https://<DOMAIN>/api/health
```

- **Před aktualizací PROD si přečtěte kapitoly „Nasazení“ v reportech** změněných položek (`docs/reports-TSx/`, `docs/reports-Nx/`). Uvádějí jednorázové kroky, např. migrace dat nebo přípravu složky záloh.
- **Migrace jsou jen dopředné.** Starší verze API nad databází, kterou migrovala novější verze, nastartuje s varováním `db.migration_unknown`, ale takový návrat není otestovaný. Spolehlivý návrat je předchozí commit a obnova zálohy pořízené před aktualizací.
- **Uživatelé** mají aplikaci jako PWA. Novou verzi načtou po potvrzení výzvy nebo obnovení stránky.

### Ověření na STAGE před povýšením

- `curl https://<STAGE>/api/health`, přihlášení, vytvoření a smazání projektu a úkolu, koš a „Zpět“.
- Offline: v prohlížeči přepnout na offline, provést změnu, obnovit stránku, připojit se a zkontrolovat odeslání.
- Živá synchronizace mezi dvěma prohlížeči.
- `docker compose ps`: všechny služby `healthy`, `backup-permissions` skončila s kódem 0.
- `docker compose logs api` bez chyb z migrací.

## 6. Pravidelný provoz

| Kdy | Co |
|---|---|
| denně (automaticky) | záloha, ping monitoringu; při výpadku pingu ověřit `docker compose logs backup` |
| každých 5 min (cron) | `ops/monitor/check.sh` |
| týdně | aktualizace systému a restart, pokud je potřeba; kontrola místa na disku (`df -h`, `docker system df`) |
| měsíčně | zkouška obnovy (kap. 7); `docker image prune` pro staré image |
| po zásahu Dependabotu (digesty image, závislosti) | běžná aktualizace přes STAGE |
| podle potřeby | rotace klíče cookie: `npm run secrets -- --rotate-session-key` a restart API; po 30 dnech `--drop-previous-session-key` a restart |

Logy: `docker compose logs <služba>`. Docker je rotuje (5 × 10 MB na službu). Bezpečnostní a auditní události mají pole `event` (např. `auth.login_failed`, `data.export`).

## 7. Obnova ze zálohy

Celý postup je v kapitole [Ochrana a obnova serverových záloh](docs/ONWARD-ARCHITEKTURA.md#ochrana-a-obnova-serverových-záloh). Ve zkratce:

- **Obnova nikdy nepřepíše používanou databázi.** Vytvoří novou kandidátní databázi (`--to-db`) a přepnutí na ni je samostatný krok (`ONWARD_DATABASE` v `.env`).
- **Zkouška obnovy za provozu:** obnovit nejnovější archiv do nové databáze bez `--credentials-from`, zkontrolovat data a kandidátní databázi smazat. Soukromý klíč age nemusí na server: archiv se dešifruje na vlastním počítači a pošle přes SSH na stdin (`restore -`).
- **Ostrá obnova:** zastavit `web`, `api` a `backup`, obnovit s `--credentials-from <dosavadní databáze>`, rotovat klíč cookie, přepnout `ONWARD_DATABASE`, ověřit a teprve potom spustit web.
- **Ztráta celého serveru:** nový server podle kap. 4; místo kroku 4 nahrajte do `secrets/` soubory z trezoru (práva 0600, vlastník `onward`), `.env` a `secrets/backup.env` vytvořte znovu. Archiv stáhněte z úložiště záloh a obnovte podle postupu výše. Pokud se `secrets/` ztratily, vzniknou nová hesla; účty pak po obnově dostanou nová hesla přes `create-user.js`.

## 8. Známá omezení před ostrým provozem

Otevřené položky z [`docs/TECHDEBT-AND-SECURITY.md`](docs/TECHDEBT-AND-SECURITY.md), které se týkají provozu:

- **Jedna instance API.** Limity pokusů jsou v paměti procesu a výchozí `EVENTS_BACKEND=memory`. Škálování na víc instancí vyžaduje `EVENTS_BACKEND=changestream` a sdílené limity, které zatím nejsou.
- **Nasazení není automatizované.** CI publikuje image do GHCR (`ghcr.io/<owner>/<repo>/{api,web,backup}`), ale `compose.yaml` image staví na serveru (`build:`). Případná automatizace (GitHub Environments: STAGE po merge, PROD s ručním schválením; nasazení přes SSH nebo z GHCR přes override soubor s `image:`) je samostatná práce.
