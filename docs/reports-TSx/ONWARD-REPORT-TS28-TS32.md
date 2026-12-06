# Onward — report z implementace TS28–TS32

Verze 1.0 · 6. 12. 2026 · navazuje na [`TECHDEBT-AND-SECURITY.md`](../TECHDEBT-AND-SECURITY.md) (v1.7)

| Položka | Změna | Ověření |
|---|---|---|
| **TS28** HTTP logy | Fastify v `apps/api/src/app.js` zapisuje z URL cestu bez parametrů. Klient dál předává hledaný text API; `reqId`, metoda, stav a auditní události s pseudonymem zůstávají. Historické logy se nepřepisují. | `audit.test.js`: výsledek hledání projde, parametr v Pino logu není, záznamy požadavku a odpovědi mají stejné `reqId`. |
| **TS29** Heslo pro CLI | `create-user.js` už nepřijímá `--password`; v terminálu čte heslo bez echa, v automatizaci z prvního řádku stdin. Mezery na začátku a konci jsou součástí hesla. Smoke účet zakládá přes stejný vstup. | Přihlášení účtem založeným skriptem, vstup z terminálu a odmítnutí starého argumentu. |
| **TS30** Produkční cookie | Se `Secure` se používá `__Host-onward_session` (`Path=/`, bez `Domain`, `HttpOnly`, `SameSite=Strict`). Vývoj přes HTTP dál používá `onward_session`. Při povoleném přechodu má nová cookie vždy přednost a platnou starou relaci API převede bez změny jejího ID; starý název prohlížeči nechá smazat. | `auth.test.js`, `sessions.test.js` a skutečný prohlížeč proti HTTPS v produkčním Compose stacku. |
| **TS31** Izolace smoke | Každý běh vytvoří náhodný projekt. Parametr `SMOKE_PROJECT` už není vstupem skriptu. Před startem a zapnutím úklidu skript kontroluje existující kontejnery, svazky, sítě a image daného projektu. Používá výslovně `compose.yaml` bez lokální `.env`; uklidí vlastní svazky i sestavené image, ne cizí služby. | Odmítnutí uživatelského názvu, kolize a nedostupného Dockeru před úklidem; samostatný produkční stack, jeho restart a úklid. |
| **TS32** CI | Test zavřené registrace v `accounts.test.js` dodává vlastní Mongo URL a klíč a nečte lokální soubor s heslem. Playwright spouští Vite na IPv4 loopbacku a kontroluje připravenost na stejné adrese. Prohlížeč dál používá oba různé hosty. | Test výchozí registrace a prohlížečový test TS9, které dříve selhaly v [běhu CI pro `be56932`](https://github.com/elarkaso/onward/actions/runs/47639517154). Podmínky publikace obrazů se nemění. |

## Aktualizace existující HTTPS instance

1. Výchozí postup odmítá starý název cookie okamžitě. Před aktualizací požádejte uživatele, aby nechali odeslat čekající offline změny; po aktualizaci se znovu přihlásí.
2. Pokud potřebujete zachovat stávající relace a důvěřujete ostatním subdoménám, nastavte před aktualizací v produkční `.env` `SESSION_COOKIE_MIGRATE_UNTIL` na krátký termín v UTC, ve formátu ISO 8601 (nejvýš 30 dní dopředu). Zachovejte stávající klíče cookie a spusťte `docker compose up -d --build`. Platná stará relace se převede při dalším požadavku, dokud termín neuplynul; nepřevedené relace vyžádají nové přihlášení. Na nové instanci termín nenastavujte.
3. Po termínu už API starý název nepřijímá ani bez restartu. Proměnnou pak odstraňte z `.env`.

## Provozní příkazy

- Vývoj: `npm run user:create -w apps/api -- --email uzivatel@example.cz`.
- Compose: `docker compose exec api node apps/api/src/cli/create-user.js --email uzivatel@example.cz`. Pro automatizaci použijte `exec -T` a přesměrujte ze správce tajemství vstup s heslem; neuvádějte heslo v příkazové řádce.
- Smoke: `npm run secrets && npm run smoke` na stroji s volnými porty 80 a 443. `SMOKE_KEEP=1 npm run smoke` nechá stack běžet a vypíše příkaz k jeho úklidu. Dva stacky nelze spustit souběžně na stejných portech, ale nečistí navzájem své prostředky.
