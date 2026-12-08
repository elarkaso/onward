# Onward — report z implementace F1

Verze 1.0 · 8. 12. 2026 · navazuje na [`FEATURES.md`](../FEATURES.md) (v1.2)

**F1** Free a placený tarif: rozsah funkcí podle účtu.

## Rozhodnutí před implementací

| Otázka | Rozhodnutí |
|---|---|
| Placené funkce | Živá synchronizace mezi zařízeními (SSE `GET /api/events`, N18) a „Nadcházející“ na víc než 14 dní (N23). Export a import dat zůstávají v obou tarifech, aby data nebyla zamčená. |
| Kvóty Free | 5 projektů, 100 oddílů, 1 000 úkolů, 300 úkolů v projektu, poznámky 5 MiB, koš a „Zpět“ 32 MiB. Potvrzení příkazů mají kvótu instance (technický limit offline fronty). |
| Kvóty Paid | Kvóty instance `QUOTA_*`. Ty jsou stropem i pro Free: účet dostane menší z obou hodnot. |
| Zkušební doba | Nový účet (registrace i CLI `user:create`) má tarif Free a 14 dní funkce a kvóty Paid (`trialUntil`). Potom sám přejde na Free. |
| Výchozí tarif | Nové účty Free (se zkušební dobou). Existující účty dostanou migrací Paid bez konce, nikomu se nic nezhorší. |
| Přechod na nižší tarif | Nic se nemaže. Obsah nad limitem jde číst, upravit, dokončit, exportovat i smazat. Nejde ho rozšiřovat: nový projekt, import, obnovení z koše ani „Zpět“ smazání, které by účet nad limitem zvětšily. Funguje to tak, že `applyUsage` kontroluje jen pole, která rostou (TS6). |
| Platby | Mimo F1. Tarif nastavuje správce přes CLI (`--until` pro tarif s koncem). |

## Chování

| Část | Chování | Co ověřuje regrese |
|---|---|---|
| Mapa tarifů | `apps/api/src/plans.js`: `PLANS` (funkce a kvóty), `effectivePlan` (Paid do `planUntil`, zkušební doba do `trialUntil`, jinak Free; účet bez pole `plan` je Free), `planQuotas`, `planSummary`, `newAccountPlan`, `planRequired`. | Konec zkušební doby i placeného tarifu s koncem přepne účet na Free bez zásahu. |
| Vynucení v API | `requireUser` čte tarif ve stejném dotazu jako přihlášení a nastaví `request.plan`, `request.features` a `request.quotas`. Příkazy, import JSON/CSV/JSONL, „Zpět“ i obnova z koše používají `request.quotas`. Chyba `QUOTA_EXCEEDED` nese `plan`. Placená funkce vrací 403 `PLAN_REQUIRED` s `issues[0].feature` (`liveSync`, `upcomingRange` s `limit`). Tarif platí podle databáze v okamžiku požadavku, změna přes CLI tedy platí hned. | Kvóta Free u příkazu i importu, pokračování po přechodu na Paid, 403 u `days=30` pro Free a 200 u `days=90` pro Paid. |
| Živá synchronizace | Free dostane na `GET /api/events` 403 `PLAN_REQUIRED`. `EventHub.liveSessions` vrací u platného přihlášení i to, zda tarif živou synchronizaci obsahuje. Kontrola `revalidateMs` a kontrola před doručením změny zavřou spojení účtu, který tarif ztratil, zprávou `event: plan-required`. Na rozdíl od `session-revoked` klienta neodhlásí. | 403 bez registrace spojení, konec tarifu během spojení (kontrola časovačem i kontrola před doručením), jiný účet běží dál, přihlášení platí. |
| Účet a tarif v API | `GET /api/auth/me` (i přihlášení, registrace, změna hesla) vrací `user.plan` = `{ id, trial, until, features }`. Nová `GET /api/auth/plan` vrací tarif, kvóty tarifu a čerpání (`users.usage`, u účtu bez počítadel změřené z dat). | Tvar odpovědi a čerpání po vytvoření projektu, úkolu a poznámky. |
| Migrace | `f1-account-plan`: účty bez `plan` dostanou `plan: 'paid'`, `planUntil: null`, `trialUntil: null`. Je idempotentní a účty s tarifem nemění. | Starý účet po migraci Paid, účet Free zůstane Free. |
| CLI | `npm run user:plan -w apps/api -- --email … [--plan free\|paid] [--until RRRR-MM-DD]`, v produkci `node apps/api/src/cli/set-plan.js`. `--until` je poslední den Paid (UTC). Nastavení tarifu ukončí zkušební dobu. Bez `--plan` jen vypíše tarif. Neznámý tarif, `--until` u Free, datum v minulosti, neplatné datum a neexistující účet skončí kódem 1 bez zápisu. | Všechny tyto případy přes skutečný proces CLI nad testovací databází. |
| Web: Účet | Nová karta „Tarif“: název tarifu (Free / Placený / Placený do … / zkušební doba do …), co obsahuje, čerpání limitů (`7 z 5 · nad limitem`, MB u poznámek a koše), limit úkolů v projektu a co platí nad limitem. Čerpání se načte při každém zobrazení stránky. | Free účet nad limitem, zkušební doba s datem konce. |
| Web: „Nadcházející“ | Rozsahy nad limit tarifu jsou vypnuté. Pod záhlavím je poznámka propojená s přepínačem (`aria-describedby`) a odkaz na Účet. Uložená volba 30 dní zůstává; pro Free se použije nejdelší dovolený rozsah, takže API nedostane zakázaný dotaz. | Zakázaný rozsah 30, dotaz jen na 14 dní, popis přepínače, zachovaná volba v zařízení. |
| Web: živá synchronizace | `subscribeLiveChanges` se nepřipojí, když tarif v cache (`['plan']`, jinak `['me']`) živou synchronizaci nemá. Připojí se, jakmile ji tarif v cache má, a odpojí se, když ji ztratí. `plan-required` spojení zavře a načte tarif. Odmítnutý stream ověřuje `/api/auth/plan` místo `/api/auth/me`: 401 odhlásí, Free čeká bez dalších pokusů, jinak se opakuje s odstupem. Free účet načítá změny jako dřív při návratu do okna (`refetchOnWindowFocus`) a při obnovení stránky. | Free bez spojení a připojení po změně tarifu, `plan-required` bez odhlášení a bez dalšího pokusu, odmítnutí 403 bez opakování. |
| Web: chyby a offline fronta | `QUOTA_EXCEEDED` s `plan: 'free'` má vlastní text (limit tarifu Free, řešení placeným tarifem, odkaz na stránku Účet). Kvóty koše a potvrzení mají dál přednost. `PLAN_REQUIRED` má vlastní text. Odmítnutý příkaz ze seznamu neuložených změn (TS55) si ukládá i `plan`, takže vysvětlení platí i po obnovení stránky. | Změna zapsaná offline a odmítnutá limitem Free po připojení: zmizí z fronty, zůstane v seznamu s `plan` a po obnovení stránky ukáže text o tarifu Free. Texty chyb v `errors.test.js`. |

Pro nasazení proběhne migrace `f1-account-plan` sama při startu API. Konfigurace se nemění; `QUOTA_*` znamenají kvóty Paid a strop pro Free. Přibyly trasa `GET /api/auth/plan`, kód chyby `PLAN_REQUIRED`, událost SSE `plan-required`, pole `users.plan`, `planUntil`, `trialUntil` a skript `user:plan`.

## Poznámky

- **Kvóty instance a tarif:** `app.quotas` nahradilo `app.quotasByPlan` (předpočítané kvóty pro každý tarif). Kód mimo trasy dostává kvóty účtu parametrem jako dřív, jen s polem `plan` (typ `Quotas` v `db/usage.js`).
- **Pomocník testů:** `ctx.signUp` zakládá účet s tarifem Paid bez konce, aby dosavadní testy dál měřily kvóty instance. Třetí parametr přepíše pole účtu (tarif).
- **Konec tarifu u živého spojení:** spojení zavře nejbližší kontrola (`revalidateMs`, výchozí 15 s) nebo první doručovaná změna. Jiné instance API (`changestream`) tarif kontrolují stejně, změnu tarifu ale change stream nenese.
- **Web a změna tarifu:** tarif se v cache obnoví při zobrazení stránky Účet, při návratu do okna (po minutě, `staleTime`), po odmítnutí streamu a po přihlášení. Upgrade přes CLI se tedy projeví nejpozději po návratu do okna nebo po obnovení stránky.

## Ověření

- API s MongoDB: nový `plans.test.js` (8 testů) a 3 testy tarifu v `events.test.js`. Registrace v `accounts.test.js` počítá s polem `plan`. Celá sada API prošla po dávkách (`--maxWorkers=3`): 275 testů ve 26 souborech, 1 přeskočený (benchmark). Běh se všemi workery najednou na tomto stroji shodil kontejner MongoDB z Testcontainers (`ECONNREFUSED`, „container is exited“). Testy tehdy padaly hromadně na připojení, ne na tarifu.
- Web: testy tarifu v `liveSync.test.js` (3), `views.test.jsx` (1), `AccountPage.test.jsx` (2), `commandQueue.test.jsx` (1, offline fronta) a `errors.test.js` (2). Celkem 310 testů ve 36 souborech prošlo.
- Doména: 305 testů prošlo.
- Playwright (desktop): nový `plans.spec.js`. Ověřuje zkušební dobu po registraci, kartu tarifu Free na stránce Účet a zamčený rozsah „Nadcházejících“, obojí s kontrolou axe. Dál prošly `accounts`, `live-sync` a `views-search` (12 scénářů).
- `npm run typecheck`, `eslint .` a `prettier --check` změněných souborů bez chyb.

## Omezení

- Platby, fakturace a webhooky poskytovatele nejsou součástí F1 (samostatná položka). Tarif nastavuje jen správce.
- E2E účet z `e2e/global-setup.js` má tarif Paid, aby scénáře pokrývaly i placené funkce. Účty registrované v E2E mají zkušební dobu Paid.
- Ostatní E2E soubory a mobilní projekt se nespouštěly.
