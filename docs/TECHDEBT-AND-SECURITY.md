# Technické dluhy a bezpečnostní rizika

Verze 1.8 · 6. 12. 2026 · navazuje na kap. 7 *Rizika a otevřené otázky* v `ONWARD-ARCHITEKTURA.md` a na kapitoly „Omezení“ v reportech N1–N13 (`docs/reports-Nx/`)

Nejdřív bezpečnost (B), potom technický dluh (D). Uvnitř každé skupiny podle závažnosti, při shodě podle poměru přínos / náklad. Závažnost předpokládá nasazení podle `compose.yaml` na veřejně dostupném serveru. Omezení, která reporty už popisují jako záměr (např. žádné sdílení projektů), tu nejsou. Výjimkou jsou ta, která na veřejném serveru znamenají riziko; položka pak na report odkazuje.

Číslování: TS1, TS2, …; čísla se po dokončení položky znovu nepoužijí (jako N3 v `ONWARD-NICE-TO-HAVES.md`).

| # | Položka | Typ | Závažnost | Náklad | Poznámka k realizaci |
|---|---|---|---|---|---|
| TS22 | Obnova zálohy vrací odvolaná přihlášení a stará hesla | B | střední | M | `ops/backup/restore.sh` obnovuje všechny kolekce aplikační databáze včetně `sessions` a `users`. Pokud se nezměnil klíč cookie, dříve odvolaná, ale dosud neexpirovaná relace může znovu platit. Obnova vrací i starší hashe hesel. Při vypnutém API neobnovovat relace z archivu a při obnově do existující databáze zrušit i relace v cíli; zneplatnit také předmigrační cookies. Do postupu obnovy přidat vynucení obnovy hesel, pokud není možné zachovat aktuální přihlašovací údaje. |
| TS23 | Import čte velké tělo před ověřením přihlášení | B | střední | S | `apps/api/src/routes/transfer.js` povoluje větší tělo pro `/api/import`, ale Fastify ho přečte a parsuje před `preHandler`, kde se teprve ověřuje přihlášení a platí limit importu. Přesunout obě kontroly před čtení těla, po kontrole CSRF; ověřit, že přihlášený uživatel může dál nahrát platný soubor až do limitu. |
| TS24 | Limity počtu záznamů v JSON importu platí až po validaci | B | střední | S | `packages/domain/src/transfer/json.js` nejprve validuje celé kolekce přes Zod a při chybě sestaví úplný `parsed.error.message`, který API klientovi neposílá. Bajtový limit sám neomezuje počet validačních chyb ani paměť na ně. Zkontrolovat délky kolekcí před validací jednotlivých položek, ponechat důvod `TOO_LARGE` a sestavovat jen omezenou diagnostiku. |
| TS25 | Odhlášení v prohlížeči nemusí ukončit relaci na serveru | B | střední | M | `apps/web/src/app/Sidebar.jsx` v `finally` uklidí lokální stav a přejde na přihlášení i při selhání požadavku. Pokud `apps/api/src/routes/auth.js` relaci nesmazal, cookie zůstane platná a aplikace může po opětovném otevření znovu načíst účet. Lokální úklid zachovat, ale trvale rozlišit čekající a potvrzené odhlášení; před dalším načtením účtu zkusit odhlášení dokončit. |
| TS26 | JSON export nemá rozpočet paměti ani omezení souběhu | B | střední | M | `apps/api/src/db/transfer.js` načte všechny dokumenty účtu do paměti a `routes/transfer.js` z nich sestaví celý formátovaný JSON řetězec. Obecný limit přihlášeného uživatele neomezuje počet současně běžících exportů; ty sdílejí paměť a CPU s ostatními požadavky. Zavést nízký limit souběhu na účet i instanci a sestavovat export s omezenou spotřebou paměti. |
| TS27 | Překlep v konfiguraci může vypnout ochrany | B | střední | S | `apps/api/src/config.js` převádí limity a kvóty přes `Number(...)` a `COOKIE_SECURE` porovnává s přesným řetězcem `true`. `NaN` vyřadí porovnání limitu a neplatná hodnota `COOKIE_SECURE` se vyhodnotí jako `false`. Při startu ověřovat povolené hodnoty i rozsahy; zachovat výchozí hodnoty pro proměnné, u nichž je prázdná hodnota záměrná. |
| TS33 | Fronta změn zahodí příkaz při dočasné chybě HTTP | D | střední | M | `apps/web/src/api/useCommand.js` opakuje jen chybu `NETWORK`. Dočasná chyba brány či serveru ukončí mutaci a ta už nečeká ve frontě, i když mohl server změnu uložit a ztratit jen odpověď. Uchovat čekající příkaz, přidat stabilní identifikátor požadavku a na serveru zabránit dvojímu provedení; ověřit jak chybu před zápisem, tak chybějící odpověď po zápisu. |
| TS34 | Větší platný účet nelze obnovit z vlastního JSON exportu | D | střední | M | Kvóty účtu v `apps/api/src/db/usage.js` dovolují více dat než limity jednoho importu v `packages/domain/src/transfer/plan.js` a `apps/api/src/routes/transfer.js`. Export stáhne celý účet, ale při zpětném importu do prázdného účtu může server tentýž soubor odmítnout. Sjednotit smlouvu exportu a importu, např. dělenou zálohou s omezenými částmi; ověřit obnovu nad nynějším limitem souboru bez zvýšení paměťové zátěže API. |
| TS35 | Veřejná doména se při znovuvytvoření webu může přepnout na `localhost` | D | střední | S | Instalační příkaz v `docs/ONWARD-ARCHITEKTURA.md` předává `DOMAIN` jen do jednoho spuštění Compose; `.env.example` nastavení neuvádí. Při pozdějším znovuvytvoření `web` bez proměnné nastaví `compose.yaml` Caddy na `localhost` a veřejná adresa přestane fungovat. Popsat trvalé nastavení, pro veřejné nasazení vyžadovat explicitní doménu a ověřovat dostupnost pod ní; `localhost` ponechat jako výslovnou volbu pro smoke. |
| TS36 | Offline testy čekají pevnou dobu místo potvrzení zápisu | D | nízká | S | `e2e/trash-offline.spec.js` a `e2e/smoke/stack.spec.js` před obnovením stránky čekají 1,5 s na uložení cache či fronty. Pod zátěží může být zápis ještě nedokončený a na rychlém stroji čekání zbytečně prodlužuje test. Před obnovením čekat na konkrétní záznam v perzistenci a po obnovení dál ověřovat chování z pohledu uživatele. |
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

Úpravy v rámci verze 1.6:
položky TS16 (smoke test produkčního stacku), TS17 (typová kontrola JSDoc v CI), TS18 (jeden kontrakt API) a TS19 (migrace s evidencí) hotové a odstraněny ze seznamu, viz `docs/reports-TSx/ONWARD-REPORT-TS16-TS19.md`. Image z CI se publikují až po zeleném smoke testu. Tabulka požadavků `COMMAND_HTTP` je nově v `@onward/domain`. Přechodná větev popisu koše z TS13 nahrazena migrací. Kontrolu, že Caddy (`encode`) nebufferuje SSE, přidá N18 do `e2e/smoke/`.

Úpravy v rámci verze 1.7:
doplněny TS22–TS36 z revize API, webu, přenosu dat, provozních skriptů a výsledků CI. TS20 zůstává otevřená; revize nemění implementaci.

Úpravy v rámci verze 1.8:
položky TS28 (HTTP logy), TS29 (heslo pro CLI), TS30 (produkční cookie), TS31 (izolace smoke testu) a TS32 (API testy a E2E v CI) hotové a odstraněny ze seznamu, viz `docs/reports-TSx/ONWARD-REPORT-TS28-TS32.md`. Před aktualizací existující HTTPS instance rozhodněte, zda dočasně povolit přechod ze staré cookie podle postupu v reportu.
