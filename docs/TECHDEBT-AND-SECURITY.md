# Technické dluhy a bezpečnostní rizika

Verze 1.16 · 7. 12. 2026 · navazuje na kap. 7 *Rizika a otevřené otázky* v `ONWARD-ARCHITEKTURA.md` a na kapitoly „Omezení“ v reportech N1–N13 (`docs/reports-Nx/`)

Nejdřív bezpečnost (B), potom technický dluh (D). Uvnitř každé skupiny podle závažnosti, při shodě podle poměru přínos / náklad. Závažnost předpokládá nasazení podle `compose.yaml` na veřejně dostupném serveru. Omezení, která reporty už popisují jako záměr (např. žádné sdílení projektů), tu nejsou. Výjimkou jsou ta, která na veřejném serveru znamenají riziko; položka pak na report odkazuje.

Číslování: TS1, TS2, …; čísla se po dokončení položky znovu nepoužijí (jako N3 v `NICE-TO-HAVES.md`).

| # | Položka | Typ | Závažnost | Náklad | Poznámka k realizaci |
|---|---|---|---|---|---|
| TS50 | Název poslední trvale smazané položky může zůstat v historii | B | nízká | S | Od TS46 `purgeTrash` (`apps/api/src/db/retention.js`) starší operace odstraní celé. U nejnovější ponechá značku kvůli pořadí „Zpět“; její `trash` stále obsahuje název. Odstranit souhrn i ze značky, zohlednit menší velikost v kvótě a ověřit, že trvale smazaná položka nejde vrátit. |
| TS51 | Odhlášení nemaže stav rozhraní předchozího uživatele | B | nízká | S | `finishSignOut` a `signOutOnUnauthorized` (`apps/web/src/features/auth/session.js:23-47`) mažou cache dotazů a IndexedDB, ale ne stav v paměti: `useUndoStore` (toast s názvem položky a `lastOpId`), `useViewStore` ani příznaky dialogů v `uiStore`. Když se v téže záložce přihlásí jiný účet, může vidět toast předchozího uživatele s tlačítkem „Zpět“ a Ctrl+Z odešle cizí `lastOpId`. Server ho odmítne, ale název už se zobrazil. Stav vynulovat ve `clearPersistedCache` / `clearDeviceData` i při změně účtu v jiné záložce (`LogoutBoundary.jsx`). Ověřit, že po odhlášení je `useUndoStore` prázdný a další účet toast nevidí. |
| TS52 | Smazání účtu prochází celou kolekci `changeEvents` | D | střední | S | Od TS46 už má `opChunks` index podle vlastníka. Smazání účtu ale stále volá `deleteMany({ ownerId })` i na `changeEvents`, kde je pouze TTL index. Ověřit plán dotazu a dobu smazání na instanci s událostmi více vlastníků; doplnit odpovídající index. |
| TS53 | Pohled „Dnes“ se po půlnoci nepřepne a offline nemá data nového dne | D | střední | S | Klíč pohledu obsahuje místní datum (`apps/web/src/api/queries.js:84-92`, `keys.js:23-24`), které se počítá jen při vykreslení. Web nemá časovač na půlnoc ani obsluhu `visibilitychange`. Záložka otevřená přes noc ukazuje včerejší „Dnes“. Nainstalovaná PWA otevřená ráno bez sítě nemá v cache klíč nového dne, proto ukáže „není uloženo“, i když včerejší data v zařízení jsou. `localDateString` a `addDays` nemají testy a Vitest běží v časovém pásmu hostitele. Přepočítat datum při změně dne a návratu do záložky. Offline použít poslední uložená data jako zástupná, nebo pohled odvodit z uložených projektů. Ověřit e2e s `page.clock` přes půlnoc online i offline a jednotkové testy dat v pásmech mimo Prahu. |
| TS54 | Akce z „Dnes“ a „Nadcházejících“ offline nevzniknou a pohled o frontě neví | D | střední | M | `useTaskCommand` (`apps/web/src/features/views/ViewTaskRow.jsx:34-46`) před příkazem volá `fetchQuery` projektu. Ten má `staleTime` 10 s (`apps/web/src/api/queries.js:69`) a výchozí `networkMode: 'online'`, takže offline dotaz čeká na síť a příkaz se nezaloží. Řádek přitom vypadá dokončený díky lokálnímu přepisu (`ViewTaskRow.jsx:104-123`). Po obnovení stránky je změna pryč. I když příkaz vznikne, optimistická změna (`apps/web/src/api/useCommand.js`) upraví jen projekty, ne data pohledů ani počet „Dnes“ v navigaci. Použít uložený stav projektu, pokud existuje, a změnu promítnout i do uložených pohledů. Ověřit komponentový test a `@pwa` e2e: offline dokončení z „Dnes“, záznam ve frontě a stav po obnovení stránky. |
| TS55 | Odmítnuté čekající změny zmizí bez stopy | D | střední | M | Při definitivním odmítnutí příkazu ukáže `onError` (`apps/web/src/api/useCommand.js:145-152`) obecný toast a `onSettled` (`:109-111`) příkaz smaže z fronty. Toast má jediné místo (`apps/web/src/features/undo/store.js:21-32`) a zmizí po 8 s (`apps/web/src/ui/Toast.jsx:7`). Když po dnech offline selže několik změn najednou (např. projekt mezitím smazalo jiné zařízení), uživatel uvidí jednu obecnou hlášku a nepozná, o které změny přišel. Uchovat seznam odmítnutých změn v zařízení (typ akce, název položky, důvod) a nabídnout ho v `ConnectionStatus`, dokud ho uživatel nezavře. Ověřit, že několik odmítnutí zůstane vidět i po obnovení stránky. |
| TS42 | Hledání vybírá kandidáty dřív, než je seřadí podle relevance | D | střední | M | `apps/api/src/read-models/views.js:61-101` vezme nejvýš 500 shod bez řazení, skóruje až tento výřez a jeho velikost vydává za celkový počet. Výsledek se silnou shodou může chybět a UI může hlásit méně shod, než existuje. Vybrat nejlepší výsledky ze všech shod bez načtení všech poznámek do API a při zastropování rozlišit přesný počet od dolní meze. Ověřit přes 500 shod, včetně silné shody mimo původní výřez. |
| TS43 | Denní serverová záloha nemusí odpovídat žádnému okamžiku | D | střední | L | `ops/backup/backup.sh:68-73` čte databázi za provozu bez společného snímku, zatímco `apps/api/src/db/run-command.js:69-136` ukládá jednu změnu do více kolekcí. Při souběžném zápisu může archiv obsahovat nekonzistentní vazby, kvóty nebo potvrzení příkazů. Zvolit konzistentní snímek nebo řízené pozastavení zápisů bez zbytečného rozšíření oprávnění zálohy. Ověřit obnovu při souběžném přesunu úkolů a shodu vazeb, kvót a potvrzení po obnově. |
| TS36 | Offline testy čekají pevnou dobu místo potvrzení zápisu | D | nízká | S | `e2e/trash-offline.spec.js` a `e2e/smoke/stack.spec.js` před obnovením stránky čekají 1,5 s na uložení cache či fronty. Pod zátěží může být zápis ještě nedokončený a na rychlém stroji čekání zbytečně prodlužuje test. Před obnovením čekat na konkrétní záznam v perzistenci a po obnovení dál ověřovat chování z pohledu uživatele. |
| TS56 | Trvalá chyba 5xx zablokuje frontu projektu natrvalo | D | nízká | S | `shouldRetry` (`apps/web/src/api/useCommand.js:91-92`) opakuje 5xx, 408 a 429 bez omezení počtu pokusů. Příkazy jednoho projektu jdou za sebou a fronta přežije obnovení stránky. Příkaz, na kterém server deterministicky selže, tak zdrží všechny další změny projektu a uživatel ho nemůže zahodit jinak než odhlášením. Omezit pokusy nebo stáří u odpovědí 5xx (ne u výpadku sítě) a příkaz pak přesunout mezi odmítnuté (TS55). Ověřit test `shouldRetry` nad limitem a frontu, ve které trvalá 500 nezdrží další příkaz. |
| TS57 | Upozornění na novou verzi aplikace se snadno ztratí | D | nízká | S | `onNeedRefresh` (`apps/web/src/app/pwa.js:15-20`) ukáže běžný toast, který přepíše další toast nebo zmizí po 8 s. Pro stejný čekající service worker se už znovu neukáže. Nainstalovaná PWA otevřená několik dní novou verzi průběžně nehledá (`registration.update()` chybí) a `pwa.js` nemá test. Upozornění držet, dokud ho uživatel nepotvrdí, a novou verzi kontrolovat periodicky. Ověřit test s nahrazeným `virtual:pwa-register`. |
| TS58 | `index.html` a `boot.js` nemají `Cache-Control` | D | nízká | S | `Caddyfile:34-37` nastavuje `Cache-Control` jen pro `/assets/*`, `/sw.js` a manifest. Pro HTML bez této hlavičky může prohlížeč bez service workeru použít heuristickou platnost a po nasazení načíst starý `index.html` s odkazy na smazané soubory v `/assets`. `try_files` pak místo skriptu vrátí HTML a stránka zůstane prázdná [odvozeno, nereprodukováno]. Nastavit `no-cache` pro `/index.html`, `/boot.js` a odpovědi z `try_files`. Ověřit hlavičky v `e2e/smoke/stack.spec.js`. |
| TS59 | CI nekontroluje shellové skripty, Dockerfile ani compose | D | nízká | S | Kritické provozní kroky jsou v shellu: `ops/backup/backup.sh`, `restore.sh`, `ops/mongo/entrypoint.sh`, `ops/monitor/check.sh`, `apps/web/entrypoint.sh` a `scripts/smoke.sh`. `.github/workflows/ci.yml` na ně nespouští `shellcheck` a na Dockerfile `hadolint`. `docker compose config` se v CI také nevolá. Trivy kontroluje jen hotové image. Doplnit tyto kontroly do úlohy `checks` a nálezy opravit nebo zdůvodnit. Ověřit zelené CI na současných souborech. |
| TS60 | Přechodová cesta pro cookie z doby před TS7 zůstala v kódu | D | nízká | S | `upgradeLegacySession` (`apps/api/src/plugins/auth.js:135-158`) podle vlastního komentáře jde odstranit 30 dní po nasazení TS7, spolu s `users.sessionVersion`. Pole dál zvyšují `apps/api/src/routes/auth.js:131` a `apps/api/src/cli/create-user.js:68`. Odstranit cestu i pole migrací (`$unset`). `SESSION_COOKIE_MIGRATE_UNTIL` z TS30 ponechat. Předtím potvrdit, že žádná nasazená instance není starší než TS7 + 30 dní. Ověřit API testy přihlášení a odvolání relací. |
| TS61 | Drobné chyby v zobrazení: iniciála s emoji a „včera“ v koši | D | nízká | S | `initial` (`apps/web/src/format.js:30`) bere první kód UTF-16, takže projekt začínající emoji dostane v navigaci a na kartě (`Sidebar.jsx:39`, `ProjectsPage.jsx:68`) znak „�“. `deletedWhen` (`apps/web/src/features/trash/TrashPage.jsx:28`) počítá „včera“ odečtením 24 h. Po dni přechodu na letní čas tak v první hodině po půlnoci položka ze včerejška ukáže datum místo „včera“. Použít první grafém a `addDays(localDateString(now), -1)`. Ověřit jednotkové testy s emoji a s datem po přechodu času. |
| TS44 | Produkční smoke neověřuje dokumentovaný vstup obnovy ze stdin | D | nízká | M | Od TS45 `scripts/smoke.sh` v izolovaném stacku vytváří archiv službou `backup` a obnovuje ze souboru do vedlejší databáze. Zbývá ověřit [dokumentovanou obnovu](ONWARD-ARCHITEKTURA.md#ochrana-a-obnova-serverových-záloh) ze stdin. |
| TS62 | Souhrny projektů se počítají zvlášť v API a ve webu | D | nízká | M | `patchListStats` (`apps/web/src/api/cache.js:62-160`) znovu implementuje agregaci z `apps/api/src/read-models/project-summaries.js:46-82` (otevřené, hotové, pod-úkoly, nejbližší termín, dnes, po termínu, bez archivovaných oddílů). Dnes se shodují, ale shodu nic nehlídá a nový údaj se musí doplnit na dvou místech. Přesunout čistou funkci souhrnu do `@onward/domain` (agregace v MongoDB může zůstat) a přidat test shody obou výpočtů nad stejnými daty. |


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

Úpravy v rámci verze 1.15:
doplněny TS45–TS62 ze statické revize API, provozní konfigurace, offline chování webu a CI. TS36, TS42, TS43 a TS44 zůstávají otevřené; revize nemění implementaci.

Úpravy v rámci verze 1.16:
TS45–TS49 dokončeny a odstraněny ze seznamu, viz [implementační report](reports-TSx/ONWARD-REPORT-TS45-TS49.md). U TS44, TS50 a TS52 je vyznačen zbývající rozsah.
