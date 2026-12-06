# Technické dluhy a bezpečnostní rizika

Verze 1.14 · 6. 12. 2026 · navazuje na kap. 7 *Rizika a otevřené otázky* v `ONWARD-ARCHITEKTURA.md` a na kapitoly „Omezení“ v reportech N1–N13 (`docs/reports-Nx/`)

Nejdřív bezpečnost (B), potom technický dluh (D). Uvnitř každé skupiny podle závažnosti, při shodě podle poměru přínos / náklad. Závažnost předpokládá nasazení podle `compose.yaml` na veřejně dostupném serveru. Omezení, která reporty už popisují jako záměr (např. žádné sdílení projektů), tu nejsou. Výjimkou jsou ta, která na veřejném serveru znamenají riziko; položka pak na report odkazuje.

Číslování: TS1, TS2, …; čísla se po dokončení položky znovu nepoužijí (jako N3 v `ONWARD-NICE-TO-HAVES.md`).

| # | Položka | Typ | Závažnost | Náklad | Poznámka k realizaci |
|---|---|---|---|---|---|
| TS42 | Hledání vybírá kandidáty dřív, než je seřadí podle relevance | D | střední | M | `apps/api/src/read-models/views.js:61-101` vezme nejvýš 500 shod bez řazení, skóruje až tento výřez a jeho velikost vydává za celkový počet. Výsledek se silnou shodou může chybět a UI může hlásit méně shod, než existuje. Vybrat nejlepší výsledky ze všech shod bez načtení všech poznámek do API a při zastropování rozlišit přesný počet od dolní meze. Ověřit přes 500 shod, včetně silné shody mimo původní výřez. |
| TS43 | Denní serverová záloha nemusí odpovídat žádnému okamžiku | D | střední | L | `ops/backup/backup.sh:68-73` čte databázi za provozu bez společného snímku, zatímco `apps/api/src/db/run-command.js:69-136` ukládá jednu změnu do více kolekcí. Při souběžném zápisu může archiv obsahovat nekonzistentní vazby, kvóty nebo potvrzení příkazů. Zvolit konzistentní snímek nebo řízené pozastavení zápisů bez zbytečného rozšíření oprávnění zálohy. Ověřit obnovu při souběžném přesunu úkolů a shodu vazeb, kvót a potvrzení po obnově. |
| TS36 | Offline testy čekají pevnou dobu místo potvrzení zápisu | D | nízká | S | `e2e/trash-offline.spec.js` a `e2e/smoke/stack.spec.js` před obnovením stránky čekají 1,5 s na uložení cache či fronty. Pod zátěží může být zápis ještě nedokončený a na rychlém stroji čekání zbytečně prodlužuje test. Před obnovením čekat na konkrétní záznam v perzistenci a po obnovení dál ověřovat chování z pohledu uživatele. |
| TS44 | Produkční smoke neověřuje zapojení záloh ani návod k obnově | D | nízká | M | `scripts/smoke.sh` spouští jen MongoDB, API a web; `apps/api/test/backup.test.js` připravuje kontejner a přístup samostatně. V izolovaném stacku ověřit zálohu ze služby `backup` a [dokumentovanou obnovu](ONWARD-ARCHITEKTURA.md#ochrana-a-obnova-serverových-záloh) do vedlejší databáze včetně vstupu ze stdin. |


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

Úpravy v rámci verze 1.9:
položky TS22 (přihlášení po obnově), TS23 (kontroly před čtením importu), TS24 (validace JSON zálohy), TS25 (potvrzení odhlášení) a TS26 (souběh a paměť exportu) hotové a odstraněny ze seznamu, viz `docs/reports-TSx/ONWARD-REPORT-TS22-TS26.md`. Při obnově na novou databázi musí správce uživatelům nastavit nová hesla; do stávající instance se hesla ze zálohy nepřenášejí.

Úpravy v rámci verze 1.10:
položka TS20 (velké komponenty webu) hotová a odstraněna ze seznamu, viz `docs/reports-TSx/ONWARD-REPORT-TS20.md`. Stav, klávesnice, příkazy a logika tažení mají vlastní hooky; všech pět částí má komponentové scénáře.

Úpravy v rámci verze 1.11:
položka TS27 (validace bezpečnostní konfigurace) hotová a odstraněna ze seznamu, viz `docs/reports-TSx/ONWARD-REPORT-TS27.md`. API před připojením k databázi odmítne neplatné hodnoty limitů, kvót, portu a `COOKIE_SECURE`; lhůtu záloh kontroluje i služba `backup`.

Úpravy v rámci verze 1.12:
položky TS33 (bezpečné opakování změn), TS34 (obnova velkých uživatelských záloh) a TS35 (trvalá konfigurace domény) hotové a odstraněny ze seznamu, viz `docs/reports-TSx/ONWARD-REPORT-TS33-TS35.md`.

Úpravy v rámci verze 1.13:
doplněny TS37–TS44 ze statické revize přihlášení, záloh a obnovy, HTTP a offline cache a hledání. TS36 zůstává otevřená; revize nemění implementaci.

Úpravy v rámci verze 1.14:
položky TS37 (souběh přihlášení a změny hesla), TS38 (práva záloh), TS39 (HTTP cache API), TS40 (obnova do nové databáze) a TS41 (samostatná offline fronta) hotové a odstraněny ze seznamu, viz `docs/reports-TSx/ONWARD-REPORT-TS37-TS41.md`. Obnova sama nepřepíná API; přechod a návrat popisuje provozní návod. TS36, TS42, TS43 a TS44 zůstávají otevřené.
