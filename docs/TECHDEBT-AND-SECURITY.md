# Technické dluhy a bezpečnostní rizika

Verze 1.5 · 6. 12. 2026 · navazuje na kap. 7 *Rizika a otevřené otázky* v `ONWARD-ARCHITEKTURA.md` a na kapitoly „Omezení“ v reportech N1–N13 (`docs/reports-Nx/`)

Nejdřív bezpečnost (B), potom technický dluh (D). Uvnitř každé skupiny podle závažnosti, při shodě podle poměru přínos / náklad. Závažnost předpokládá nasazení podle `compose.yaml` na veřejně dostupném serveru. Omezení, která reporty už popisují jako záměr (např. žádné sdílení projektů), tu nejsou. Výjimkou jsou ta, která na veřejném serveru znamenají riziko; položka pak na report odkazuje.

Číslování: TS1, TS2, …; čísla se po dokončení položky znovu nepoužijí (jako N3 v `ONWARD-NICE-TO-HAVES.md`).

| # | Položka | Typ | Závažnost | Náklad | Poznámka k realizaci |
|---|---|---|---|---|---|
| TS16 | E2E netestuje produkční stack | D | střední | M | Playwright spouští API přes `node` a web přes Vite (dev, `preview`). Nic tedy neověří `Caddyfile` (směrování `/api/*`, `try_files`, `Cache-Control` pro `sw.js`, `encode`, bezpečnostní hlavičky z TS1; CSP zatím ověřuje jen `vite preview`, který hlavičky čte z `Caddyfile`), Dockerfile (od TS10 Caddy jako neprivilegovaný uživatel), healthchecky v compose (od TS8 i zakládání uživatelů MongoDB), `TRUST_PROXY` ani kontrolu `Sec-Fetch-Site` / `Origin` za Caddy (TS9). CI podle reportu N12–N13 na GitHubu zatím vůbec neběželo, takže ani sken Trivy z TS10. Návrh: job `smoke` po `images`: `docker compose up --wait` se sestavenými image, potom několik testů Playwrightu proti `https://localhost` (přihlášení, hlavičky, offline start). Pro N18 se tu ověří, že `encode` nebufferuje SSE. |
| TS17 | Typová kontrola JSDoc běží jen v editoru | D | nízká | M | `apps/web/jsconfig.json` má `checkJs: true`, ale `typescript` není v závislostech a CI `tsc` nespouští. Typy v JSDoc (`ImportPlan`, `Scope`, `Changes`, signatury `runCommand`) tak nic nevynucuje a mohou se rozcházet s kódem. `apps/api` a `packages/domain` konfiguraci nemají vůbec. Přidat `typescript` do devDependencies, `jsconfig.json` do všech workspaců, skript `typecheck` (`tsc -p … --noEmit`) a krok v jobu `checks`. Začít se `strict: false`, chyby opravit postupně. |
| TS18 | Kontrakt API je dvakrát: trasy na serveru a `http.js` na klientu | D | nízká | S | `apps/web/src/api/http.js` ručně mapuje typ příkazu na metodu, cestu a tělo. Trasy v `apps/api/src/routes/*.js` totéž definují nezávisle a žádný test neověří, že se shodují. Nový příkaz nebo přejmenování cesty se tak projeví až v E2E (N14–N16 přidaly `project.view`, `project.doneSection`, `section.archive` / `restore` a `PUT …/done-section`; pokrývají je API testy `board.test.js`, ne kontrola shody). Návrh: test v `apps/api/test`, který pro každý typ z `COMMANDS` vezme požadavek z `HTTP` a přes `app.inject` ověří, že trasa existuje a příkaz proběhne. Nebo přesunout tabulku tras do `@onward/domain` a registrovat z ní i trasy API. |
| TS19 | Migrace schématu bez evidence verzí | D | nízká | S | Jediná migrace (`migrateOpsTtl` v `apps/api/src/db/mongo.js`) běží při každém startu: `ops.indexes()` + `updateMany` přes operace bez `expiresAt`. Chybí záznam o tom, co už proběhlo, i pořadí migrací. N14–N16 (`view`, `doneSectionId`, `archivedAt`, `doneFromSectionId`) migraci nepotřebovaly: chybějící pole znamená výchozí hodnotu. Další změna, která bude potřebovat přepsat data, by ale přidala další ad-hoc funkci. Návrh: kolekce `migrations` (`_id` = název, `appliedAt`), seznam migrací v pořadí, spuštění při startu před `listen` (API běží v jedné instanci) a CLI `npm run migrate -w apps/api` pro ruční běh. |
| TS20 | Velké komponenty webu | D | nízká | M | `task-detail/TaskDetail.jsx` (486 řádků), `project/ProjectPage.jsx` (479), `project/dnd.jsx` (390), `project/SectionCard.jsx` (329) a `app/Sidebar.jsx` (281) míchají načítání dat, obsluhu kláves, tažení a vykreslení. N14 z `ProjectPage.jsx` (dřív 622 ř.) oddělilo tělo stránky (`ProjectBody.jsx`: seznam a nástěnka) a dialogy (`ProjectDialogs.jsx`); stav, zkratky a menu projektu v něm zůstaly. Dál: hooky pro data a akce (vzor `useTaskActions.js`, `useProjectShortcuts.js`) oddělit od prezentačních komponent a ke každé části přidat komponentový test. |


Instrukce pro AI Agenta:
V případě zadání některé z těchto položek TSx vypracuj implementační report a tento seznam uprav podle stavu položky (tj. v případě úspěšného vyhotovení položky tu položku smaž)

Úpravy v rámci verze 1.0:
první verze seznamu. Vychází z kontroly kódu (`apps/api`, `apps/web`, `packages/domain`, `compose.yaml`, `Caddyfile`, Dockerfile, CI), z `npm audit` ke dni vydání a z omezení uvedených v architektuře (kap. 6.3 a 7) a v reportech N1–N13.

Úpravy v rámci verze 1.1:
položky TS1 (bezpečnostní hlavičky), TS2 (JSON parser), TS3 (data v zařízení po odvolání přihlášení), TS4 (registrace ve výchozím stavu zavřená) a TS5 (zálohy) hotové a odstraněny ze seznamu, viz `docs/reports-TSx/ONWARD-REPORT-TS1-TS5.md`. Odvolané přihlášení vrací vlastní kód `SESSION_REVOKED`; TS4 navíc kontroluje nová hesla proti seznamu běžných hesel; lhůtu záloh uvádí dialog smazání účtu, protože zásady ochrany dat projekt zatím nemá. Odkazy na TS1 a TS4 v TS10, TS14 a TS16 upraveny podle nového stavu.

Úpravy v rámci verze 1.2:
po dokončení N14–N16 (`docs/reports-Nx/ONWARD-REPORT-N14-N16.md`) aktualizovány TS18 (nové příkazy a trasy), TS19 (N14–N16 migraci nepotřebovaly) a TS20 (`ProjectPage.jsx` rozdělený na tělo stránky a dialogy, zbytek položky platí).

Úpravy v rámci verze 1.3:
položky TS6 (limity a kvóty), TS7 (přihlášení jako záznam na serveru, rotace klíče), TS8 (MongoDB s přihlášením), TS9 (CSRF) a TS10 (dodavatelský řetězec) hotové a odstraněny ze seznamu, viz `docs/reports-TSx/ONWARD-REPORT-TS6-TS10.md`. Limity nově počítá jedno počítadlo místo `@fastify/rate-limit`; kvóty hlídají i počet oddílů. Cookie z doby před TS7 se po nasazení vymění, uživatelé se nemusí znovu přihlašovat. Aktualizace existující instance potřebuje `npm run secrets` a jednorázový převod svazku `caddy-data` na uživatele 10001 (report, kap. 8). Podle nového stavu upraveny TS14 (kvóta úkolů v projektu hotová), TS15 (digest image) a TS16 (co dál ověřit v produkčním stacku).

Úpravy v rámci verze 1.4:
položky TS11 (CSV injection), TS12 (auditní logy a rotace logů), TS13 (před-obraz nad 16 MB), TS14 (příkaz načítá celý projekt) a TS15 (verze Node v CI) hotové a odstraněny ze seznamu, viz `docs/reports-TSx/ONWARD-REPORT-TS11-TS15.md`. TS14 nepřidal pole `ancestors`: podstrom a předky najde z kostry oddílu, data a schéma se nemění. Restarty kontejnerů hlídá skript `ops/monitor/check.sh` z cronu hostitele (nastavení v reportu, kap. 3.3).

Úpravy v rámci verze 1.5:
položka TS21 (MongoDB po restartu kontejneru nenastartuje) hotová a odstraněna ze seznamu, viz `docs/reports-TSx/ONWARD-REPORT-TS21.md`. `ops/mongo/entrypoint.sh` klíč z minulého startu před zápisem smaže. Na nasazené instanci stačí `git pull`: skript je do kontejneru připojený ze složky `ops/mongo`, takže ho použije už příští start.
