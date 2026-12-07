# Onward — report z implementace TS45–TS49

Navazuje na [seznam technických dluhů a rizik](../TECHDEBT-AND-SECURITY.md), verze 1.15.

| Položka | Co se mění pro uživatele nebo správce |
|---|---|
| **TS45 — provozní omezení** | Compose omezuje paměť, počet procesů, zápis mimo svazky a dočasné adresáře i oprávnění jednotlivých služeb. MongoDB má vlastní limit cache WiredTiger. Záloha čte tajné údaje pod UID jejich vlastníka, nikoli pod rootem. Caddy omezuje dobu příjmu hlaviček a těla požadavku, Fastify také délku příjmu a nečinnost spojení. Dlouhé odpovědi včetně živé synchronizace nemají v Caddy pevný limit délky zápisu. |
| **TS46 — kvóta historie a potvrzení** | `QUOTA_RETAINED_MB` (výchozí 256 MiB na účet) omezuje objem historie pro „Zpět“ a koš, nikoli jen počet živých úkolů. `QUOTA_RECEIPTS` (50 000 na účet) omezuje počet potvrzení pro bezpečné opakování příkazů. Uložený klíč lze znovu potvrdit i při vyčerpané kvótě. Nový zápis, který by překročil strop, vrátí `403 QUOTA_EXCEEDED`; ani část změny se neprovede. |
| **TS47 — náročná čtení** | Načtení projektu má vlastní limit 60 požadavků za minutu a CSV export 10 za minutu na účet; hledání si ponechává 120 za minutu. Překročení vrátí `429`. Dotazy pro projekty, přehledy, hledání, CSV a seznam koše mají v MongoDB `maxTimeMS` 5 s; při vypršení vrátí API `503 QUERY_TIMEOUT` s `Retry-After`. Úkolová část souhrnů projektů počítá výsledky z krycího indexu bez načítání poznámek. |
| **TS48 — přihlášení a živá spojení** | `MAX_SESSIONS_PER_USER` (výchozí 20, nejvýš 200) při dalším přihlášení vyřadí nejstarší zařízení podle času vydání relace. Jeho cookie přestane fungovat a živá spojení skončí. `EVENTS_MAX_PER_OWNER` (výchozí 32) omezuje součet SSE spojení všech relací jednoho účtu na jedné instanci API. Nadále platí limity 8 na relaci a 2 000 na instanci. |
| **TS49 — audit dat** | Události `data.export`, `data.import`, `trash.purge` a `project.delete` nesou účet, `reqId` a podle operace formát, identifikátory nebo počty. Export značí zahájení přenosu, nikoli převzetí celého souboru klientem. Import a smazání se zaznamenají až po provedení; zopakování potvrzeného smazání nevytvoří druhou událost. V přístupovém logu spojuje `reqId` příchozí řádek s výsledkem (`res.statusCode`, po ověření účtu také `res.userId`). Názvy, poznámky, soubory ani cookie do událostí nepatří. |

## Nasazení a obnova

- Před aktualizací pořiďte zálohu. Při více instancích API zastavte staré zapisující instance, spusťte migraci jednou nad stejnou databází a teprve poté spusťte nové instance. Staré API nové čítače neaktualizuje. Indexy se vytvoří při startu.
- `ts46-retained-bytes` dopočítá velikost dřívější historie. Pro „Zpět“ se zachovává poslední operace, ne řetězec všech předchozích úprav. Koš si nadále drží smazané položky po 30 dní. Při přeplnění pomůže vysypání koše nebo uvolnění místa po vypršení; překročený limit potvrzení není důvodem smazat dosud platný klíč.
- **Koš zůstává součástí serverové zálohy.** Kvóty omezují data v aktivní databázi, nemažou již pořízené archivy. Jejich životnost nadále řídí `BACKUP_KEEP_DAYS`.
- Pro zálohu použijte vyhrazený adresář, ne sdílenou složku s jinými soubory. Hodnoty `ONWARD_API_UID`, `ONWARD_BACKUP_DIR`, limity paměti a velikost `/tmp` popisují `.env.example` a [provozní návod](../ONWARD-ARCHITEKTURA.md#ochrana-a-obnova-serverových-záloh). Při navýšení kvót zkontrolujte i prostor a čas na import zálohy.
- Limit dotazu je limit databáze, nikoli záruka celkové doby HTTP odpovědi. Detail projektu i CSV nadále přenášejí celý projekt. Pro více instancí API použijte `EVENTS_BACKEND=changestream`, aby i ostatní instance zaznamenaly vyřazení relace.

## Ověření

- **API:** 230 testů ve 21 souborech nad izolovanou MongoDB, následně 10 testů zálohování a obnovy. Prošly mimo jiné třetí cyklus vytvoření a smazání přes kvótu, uvolnění místa po vysypání koše a TTL, části před-obrazu přežívající rodičovskou operaci, souběžné příkazy a přihlášení, odpojení vyřazeného zařízení mezi dvěma instancemi a izolace SSE mezi účty. Test auditu kontroluje i nepřítomnost názvu, poznámky a cookie v logu. Při prvním běhu souběžném se smoke se přerušilo spojení s testovací MongoDB; uvedené výsledky jsou ze samostatného běhu.
- **Produkční stack:** `npm run smoke` prošel (12 scénářů Playwright). V dočasném Compose projektu proběhly i `docker inspect`, kontrola skutečného UID a capabilities, příprava staršího adresáře záloh, záloha a obnova do jiné databáze. Pomalé tělo bylo ukončeno při zkráceném testovacím limitu 8 s, hlavičky při 10 s; SSE vydrželo déle než limit příjmu těla.
- **Web a statické kontroly:** 22 testů chybových hlášení, překladů, příkazů a CSP; `npm run typecheck`, `npm run lint` a cílený `prettier --check` prošly.

### Čtení u velkého projektu

`npm run bench:reads -w apps/api`: lokální API nad skutečnou MongoDB, 5 000 úkolů s celkem 50 000 000 bajty poznámek, bez komprese a přenosu přes síť. Jeden běh, nikoli garantovaná latence.

| Čtení | Celkový čas | Nejdelší prodleva smyčky událostí |
|---|---:|---:|
| Detail projektu | 313 ms | 179 ms |
| CSV projektu | 411 ms | 272 ms |
| Souhrny projektů | 9 ms | 2,1 ms |

`explain` agregace úkolů pro souhrny prošel bez `FETCH` a bez čtení dokumentů (`totalDocsExamined = 0`). U velkého detailu a CSV zůstává významná cena serializace v Node.js; limit požadavků omezuje četnost, nikoli cenu jedné odpovědi.
