# Onward — implementační plán MVP

Verze 1.0 · 4. 12. 2026 · navazuje na `ONWARD-VIZE.md` (v1.0) a `ONWARD-ARCHITEKTURA.md` (v1.0)

Plán převádí architekturu na konkrétní kroky. Fáze 1–3 tvoří MVP (backend, frontend, testy). Fáze 4 obsahuje nice-to-haves mimo MVP a fáze 5 popisuje výsledný aplikační model hotového MVP.

## 0. Rozhodnutí a odchylky od architektury

| # | Architektura | Plán | Důvod |
|---|---|---|---|
| O1 | `fastify-type-provider-zod` | vlastní malý helper `parse(schema, data)` nad zod v handlerech | provider v aktuální verzi vyžaduje `@fastify/swagger` a `openapi-types` jako peer závislosti. Helper má 10 řádků a je čitelnější pro začátečníka. Zod schémata zůstávají v `@onward/domain` a sdílí je FE i API. |
| O2 | Style Dictionary 4 | vlastní skript `scripts/build-tokens.js` (DTCG → `tokens.css` + kontrola `contrast-pairs.json`) | vize výslovně připouští „jednoduchý skript“. Rozlišení referencí `{color.red.600}` a výpočet kontrastu jsou ~120 řádků bez závislosti. |
| O3 | „je to poslední operace?“ podle `ops.at` | pořadové číslo `seq` z čítače `users.opSeq` (inkrement v každé zapisující transakci) | dvě operace ve stejné milisekundě by `at` nerozlišil. Čítač navíc serializuje zápisy jednoho vlastníka, takže I9 platí i při souběhu dvou zařízení. Index `{ownerId: 1, seq: -1}`. |
| O4 | React Router v7 | aktuální React Router (library mode, stejné API `createBrowserRouter`) | nejnovější stabilní verze v době vývoje |
| O5 | Testcontainers pro integrační testy | beze změny. `MongoDBContainer` startuje single-node replica set, takže testy pokrývají i transakce. | – |
| O6 | `afterId = null` znamená konec oddílu | `afterId` chybí = konec, `null` = začátek, id = za tento uzel | jinak by nešlo přesunout položku na první místo. Klient zná sourozence, takže „konec“ vyjádří vynecháním pole. |
| O7 | `CreateProject {id, name}` | `CreateProject {id, sectionId, name}` | klient generuje i id výchozího oddílu, aby optimistický oddíl měl stejné id jako na serveru |
| O8 | obraz `mongo:8` | `mongo:8.0` ve verzi ≥ 8.0.37 | starší 8.0.x na jádře Linux 6.19–7.0.x (Ubuntu `7.0.0-XX-generic`) odmítne start ([release notes](https://www.mongodb.com/docs/manual/release-notes/8.0/)) |
| O9 | rate-limit přihlášení | 10 pokusů / 15 min pro dvojici IP + e-mail | omezuje hádání hesla k účtu a zároveň neblokuje ostatní účty za stejnou IP (NAT, testy) |

Upřesnění tam, kde architektura nechává volnost:

- **Revize projektu (`rev`) se do „Zpět“ nevrací.** Před-obraz projektu se obnoví s aktuální `rev + 1`, revize tak jen roste.
- **Idempotence vytvoření:** `CreateProject`, `CreateSection` a `CreateTask` s `id`, které už vlastník má, vrátí 200 s existujícím dokumentem a bez nové operace (opakovaný požadavek po výpadku sítě).
- **Statistiky S1 závisí na dni klienta** („Dnes 2“, „1 po termínu“), proto klient posílá `?today=YYYY-MM-DD`.
- **Přihlášení:** jeden účet zakládaný CLI. Cookie má příznak `Secure` v produkci (`NODE_ENV=production`), ve vývoji a testech ne (http://localhost).

## 1. Fáze 1 — Backend (MVP)

Cíl: běžící API nad MongoDB v Dockeru, které realizuje všechny příkazy UC-01 až UC-15 a čtecí modely z kap. 2.6 architektury.

### 1.1 Repozitář a infrastruktura

| Krok | Výstup | Hotovo když |
|---|---|---|
| 1.1.1 | kořenový `package.json` s npm workspaces `apps/*`, `packages/*`; skripty `dev`, `test`, `lint`, `tokens` | `npm install` projde |
| 1.1.2 | `compose.yaml` (mongo rs0, api, web s Caddy, backup), `compose.dev.yaml` (port Mongo na 127.0.0.1) | `docker compose -f compose.yaml -f compose.dev.yaml up -d mongo` → healthy |
| 1.1.3 | `scripts/build-tokens.js`: `tokens/*.json` → `apps/web/src/styles/tokens.css`, kontrola kontrastu všech témat | téma pod limitem shodí skript s chybou |
| 1.1.4 | `scripts/session-key.js` → `secrets/session_key` (32 B) | API se s klíčem nastartuje |
| 1.1.5 | ESLint (flat config) + Prettier, `.gitignore`, `.env.example` | `npm run lint` čistý |

### 1.2 Balíček `@onward/domain` (čisté JS, sdílený FE i BE)

| Soubor | Obsah |
|---|---|
| `errors.js` | `DomainError(code, detail)`; kódy `VALIDATION`, `NOT_FOUND`, `PROJECT_ARCHIVED`, `LAST_SECTION`, `MOVE_INTO_SELF`, `UNDO_STALE` |
| `schemas.js` | zod: `name` (1–200, ořez, 1 řádek), `title` (1–500), `note` (≤ 20 000), `priority`, `due` (`YYYY-MM-DD` nebo `null`), `id` (UUID); vstupy všech příkazů |
| `rank.js` | `rankBetween`, `rankAfter(siblings, afterId)` nad `fractional-indexing`; porovnání `(rank, _id)` |
| `state.js` | `createState({projects, sections, tasks})` → mapy; `applyChanges(state, changes)` → nový stav (neměnný); `mergeChanges` |
| `tree.js` | `childrenOf`, `descendantIds`, `ancestorIds`, `buildSectionTree`, `childProgress` (`n/m`), `sectionCounts`, `projectProgress`, `flattenVisible` |
| `commands/*.js` | 17 čistých funkcí `(state, input, now) → changes` (seznam v 1.2.1) |
| `moves.js` | pomocné výpočty cíle přesunu: `indentTarget`, `outdentTarget`, `moveUpTarget`, `moveDownTarget`, `moveToSectionEnd`; řazení sekcí a projektů |
| `dates.js` | `dueLabel(due, today)` → `{kind: 'overdue'|'today'|'tomorrow'|'future', text}` („Dnes“, „Zítra“, „Po 18. 11.“, „Po termínu · 12. 11.“) |
| `index.js` | veřejné API balíčku |

#### 1.2.1 Příkazy a invarianty

| Příkaz | Invarianty | Změny |
|---|---|---|
| `createProject` | I6, rank za posledním aktivním | +projekt (`rev 0`), +oddíl „Úkoly“ (I1) |
| `renameProject`, `moveProject` | I5, I6 | `name` / `rank` |
| `archiveProject`, `restoreProject` | – | `status`, `archivedAt` |
| `deleteProject` | – | −projekt, −oddíly, −úkoly |
| `createSection`, `renameSection`, `moveSection` | I5, I6 | +oddíl / `name` / `rank` |
| `deleteSection` | I1 (`LAST_SECTION`), I5 | −oddíl, −jeho úkoly |
| `setSectionCollapsed` | – (předvolba, bez operace) | `collapsed` |
| `createTask` | I5, I6, I4 nahoru | +úkol, otevření hotoví předci |
| `updateTask` | I5, I6 | jen poslaná pole |
| `completeTask` | I5, I4 dolů | úkol + otevření potomci hotovo |
| `reopenTask` | I5, I4 nahoru | úkol + hotoví předci otevřeno |
| `moveTask` | I2, I3 (`MOVE_INTO_SELF`), I4, I5 (zdroj i cíl) | rank; při změně místa `parentId`, `sectionId`, `projectId` podstromu |
| `deleteTask` | I5 | −podstrom |

Výstup každého příkazu: `{projects?, sections?, tasks?}` kde každá položka je `{upsert: [dokument], remove: [id]}`.

### 1.3 API (`apps/api`, Fastify 5, ESM, bez build kroku)

| Krok | Soubor | Obsah |
|---|---|---|
| 1.3.1 | `config.js` | načtení prostředí (`MONGO_URL`, `SESSION_KEY_FILE`, `PORT`, `NODE_ENV`) |
| 1.3.2 | `db/mongo.js`, `db/indexes.js` | připojení, `createIndexes` při startu (tabulka 3.2 architektury, `ops` TTL 24 h) |
| 1.3.3 | `db/project-state.js` | načtení stavu projektů (`ownerId` filtr, I8) |
| 1.3.4 | `db/run-command.js` | obecný běh příkazu v transakci: načti stav → příkaz → před-obraz → `bulkWrite` → `rev + 1` → operace se `seq` |
| 1.3.5 | `db/undo.js` | `UndoOperation`: kontrola I9, obnovení před-obrazu, `undoneAt` |
| 1.3.6 | `read-models/project-summaries.js` | agregace S1 / S4 / D3 (počty, průběh, nejbližší termín, dnes, po termínu, oddíly) |
| 1.3.7 | `http/errors.js`, `http/parse.js` | problem+json (RFC 9457) s `code`; zod → 400 `VALIDATION` |
| 1.3.8 | `plugins/auth.js` | `@fastify/secure-session`, `requireUser` hook, `@fastify/rate-limit` na přihlášení |
| 1.3.9 | `routes/*.js` | `auth`, `projects`, `sections`, `tasks`, `ops`, `health` (tabulka 4.3 architektury) |
| 1.3.10 | `app.js`, `server.js` | `buildApp(deps)` pro testy (`app.inject`), `server.js` pro běh |
| 1.3.11 | `cli/create-user.js` | `npm run user:create -w apps/api -- --email …` (heslo ze vstupu, argon2id) |
| 1.3.12 | `Dockerfile` | `node:24-alpine`, jen produkční závislosti |

Hotovo když: `curl` projde přihlášením, založením projektu, úkolu, dokončením a `undo`; `GET /api/health` vrací 200.

## 2. Fáze 2 — Frontend (MVP)

Cíl: responzivní SPA podle obrazovek S1–S4, D1–D4 a toků z kap. 4.2 vize.

### 2.1 Základ

| Krok | Výstup |
|---|---|
| 2.1.1 | Vite + React 19 (`.jsx`), proxy `/api` → `localhost:3000`, `jsconfig.json` s `checkJs` |
| 2.1.2 | `styles/tokens.css` (generovaný), `global.css` (reset, `.sr-only`, fokus, `prefers-reduced-motion`), písmo Inter self-hosted |
| 2.1.3 | `ui/`: `Icon` (SVG sprite z náhledu), `Button`, `IconButton`, `Checkbox`, `Badge`, `Dialog` (React Aria Modal), `Menu` (React Aria), `Toast`, `EmptyState` |
| 2.1.4 | `app/`: router (`/login`, `/`, `/archiv`, `/p/:projectId`, `/p/:projectId/u/:taskId`), `QueryClient`, ochrana přihlášením |

### 2.2 Datová vrstva

| Krok | Výstup |
|---|---|
| 2.2.1 | `api/client.js`: `fetch` s `credentials`, chyby problem+json → `ApiError(code)`; 401 → přesměrování na přihlášení |
| 2.2.2 | `api/keys.js`: `['projects', status]`, `['project', id]`, `['me']` |
| 2.2.3 | `api/useCommand.js`: obecná optimistická mutace. `onMutate` spustí doménový příkaz nad cache a `applyChanges`, `onSuccess` sloučí `changes` ze serveru a uloží `lastOpId`, `onError` vrátí snapshot a ukáže toast ⚠. `scope: {id: projectId}` řadí mutace projektu. |
| 2.2.4 | `features/undo/`: Zustand store (toast, `lastOpId`), globální `Ctrl+Z`, `UNDO_STALE` → „Tuto akci už nejde vrátit“ |
| 2.2.5 | `errors.js`: české texty podle `code` |

### 2.3 Obrazovky a dialogy

| Krok | Obrazovka | Obsah |
|---|---|---|
| 2.3.1 | Přihlášení | e-mail, heslo, chyba ⚠ |
| 2.3.2 | Shell | postranní panel (logo, Všechny projekty, seznam projektů s počty, „+“, Archiv), na mobilu výsuvný; FAB |
| 2.3.3 | S1 Projekty | karty (otevřené, oddíly, průběh, „7 z 16 hotovo“, nejbližší termín / po termínu / dnes), karta „+ Nový projekt“, E1 prázdný stav |
| 2.3.4 | D1 Nový projekt | dialog s názvem, `Enter` → S2 s fokusem na „Přidat úkol“ |
| 2.3.5 | S2 Projekt | hlavička (drobečky, název, „+ Oddíl“, menu ⋯), oddíly jako karty (sbalení, počet, `+`, menu ⋯: přejmenovat, posunout, smazat), strom úkolů, řádek přidání, „Dokončené (n)“, E2/E3 |
| 2.3.6 | Řádek úkolu | úchyt, šipka, checkbox, název (2 řádky), štítky (priorita, termín, po termínu, `n/m`, poznámka), akce (Přesunout, ⋯: Zanořit, Vynořit, Přesunout do…, Smazat) |
| 2.3.7 | S3 Detail | panel 400 px / celá obrazovka; název (editace), priorita (segmenty), termín (date input), poznámka, podstrom, „+ Přidat pod-úkol“, smazat, vytvořeno |
| 2.3.8 | S4 Archiv | archivované projekty, Obnovit, Smazat trvale |
| 2.3.9 | D2 Potvrzení | počty („Smažou se 3 oddíly a 16 úkolů“), u projektu nabídka „Archivovat“, fokus na „Zrušit“ |
| 2.3.10 | D3 Přesunout do… | hledání, oddíly seskupené po projektech, `Enter` |
| 2.3.11 | D4 Zkratky | tabulka kláves + vypínač jednoklávesových zkratek (localStorage) |

### 2.4 Interakce

| Krok | Výstup |
|---|---|
| 2.4.1 | Roving tabindex přes celý seznam (jedna zastávka Tabu), `role=tree` po oddílech, `treeitem` s `aria-level`, `aria-expanded`, `aria-selected` |
| 2.4.2 | Zkratky (tinykeys): `N`, `P`, `↑/↓`, `J/K`, `→/←`, `Mezerník`/`X`, `Enter`, `Esc`, `Alt+↑/↓`, `Ctrl+]`/`Ctrl+[`, `M`, `Del`, `Ctrl+Z`, `?`; ignorování textových polí, vypínač jednoklávesových |
| 2.4.3 | Tažení (dnd-kit): řádky úkolů v rámci projektu i mezi oddíly, hlavičky oddílů, projekty v navigaci; `TouchSensor` 300 ms |
| 2.4.4 | Řádek přidání: `Enter` uloží a zůstane otevřený, `Esc` zavře, `Tab`/`Shift+Tab` zanoří / vynoří nový řádek |
| 2.4.5 | Toasty: „Dokončeno včetně 2 pod-úkolů · Zpět“, „Přesunuto do Backlog · Zpět“, „Úkol smazán · Zpět“ (8 s, pauza při hoveru) |

Hotovo když: všechny toky z kap. 4.2 vize projdou myší i klávesnicí na desktopu a na mobilní šířce 390 px.

## 3. Fáze 3 — Testy (MVP)

| Úroveň | Nástroj | Pokrytí | Kde |
|---|---|---|---|
| Unit — doména | Vitest | každý příkaz a invariant I1–I7, `rank`, strom a počty, `dueLabel`, cíle přesunu | `packages/domain/test` |
| Integrační — API | Vitest + `@testcontainers/mongodb` + `app.inject` | přihlášení a 401, každá trasa, I5, I8 (cizí vlastník → 404), I9 (`UNDO_STALE`), undo každého typu operace, idempotence, souběh dvou zápisů do projektu (transakce), problem+json | `apps/api/test` |
| Komponentové — FE | Vitest + Testing Library (jsdom) | `Checkbox`, řádek úkolu (štítky, ARIA), řádek přidání (Enter/Esc/Tab), D2 počty, `useCommand` (optimistika a rollback) | `apps/web/src/**/*.test.jsx` |
| E2E | Playwright + `@axe-core/playwright` | toky 4.2: přihlášení, projekt, oddíl, úkol, pod-úkol, dokončení + Zpět, přesun, smazání + Zpět, archivace; klávesnice; mobil 390 px; axe bez porušení WCAG A/AA | `e2e/` |

Hotovo když: `npm test` (unit + integrační + komponentové) a `npm run e2e` jsou zelené.

## 4. Fáze 4 — Nice-to-haves (po MVP)

Seřazeno podle poměru přínos / náklad. Každá položka staví na hotovém MVP bez změny architektury.

| # | Položka | Náklad | Poznámka k realizaci |
|---|---|---|---|
| N1 | Tmavé téma + přepínač Systém / Světlé / Tmavé | S | tokeny hotové, jen `data-theme` + `prefers-color-scheme` + volba v D4 |
| N2 | Export / import JSON | S | `GET /api/export`, `POST /api/import` (nová id, transakce) |
| N3 | Pohledy „Dnes“ a „Nadcházející“ | M | index `{ownerId, done, due}`, nový čtecí model |
| N4 | Vyhledávání | M | MongoDB text index nad `title` a `note` |
| N5 | Koš (obnovení starších akcí) | M | delší TTL `ops`, obrazovka nad smazanými před-obrazy |
| N6 | Offline / PWA | L | service worker, persistovaná cache TanStack Query, fronta mutací (klientská id jsou připravená) |
| N7 | i18n (angličtina) | M | texty podle `code` jsou už oddělené od API |
| N8 | Řazení podle termínu / priority, „Skrýt dokončené“ | S | čistě klientské, nad stromem z domény |
| N9 | Rychlé zadání („zítra !!“) | S | parser v doméně, sdílený |
| N10 | Více uživatelů a registrace | M | `ownerId` je všude od začátku |
| N11 | CI (GitHub Actions): lint, testy, e2e, build obrazů | S | |
| N12 | Zanoření tažením (vodorovný posun) | M | dnd-kit projekce hloubky |

> **Aktualizace:** seznam se dál vedl v `ONWARD-NICE-TO-HAVES.md`, který čísluje N1, N2, N4–N13 (N3 se nepoužívá). Položky N3–N12 této tabulky tam odpovídají N4–N13: Pohledy = N4, Vyhledávání = N5, Koš = N6, Offline / PWA = N7, i18n = N8, Řazení = N9, Rychlé zadání = N10, Více uživatelů = N11, CI = N12, Zanoření tažením = N13. Reporty a komentáře v kódu používají číslování z `ONWARD-NICE-TO-HAVES.md`. Vyhledávání místo textového indexu používá regulární výraz (viz `ONWARD-REPORT-N4-N5.md`, kap. 2). Všechny položky jsou hotové.

## 5. Fáze 5 — Výsledný aplikační model hotového MVP

### 5.1 Komponenty běhu

```mermaid
flowchart LR
  subgraph browser["Prohlížeč"]
    R["Router<br/>/, /archiv, /p/:id, /p/:id/u/:taskId"] --> F["features/*<br/>S1–S4, D1–D4"]
    F --> UC["useCommand<br/>optimistická mutace"]
    F --> UQ["useQuery<br/>projects, project"]
    UC --> D1["@onward/domain<br/>příkazy, strom"]
    UC --> ST["Zustand<br/>toast, lastOpId, zkratky"]
  end
  UC -->|"POST/PATCH/DELETE /api"| C["Caddy"]
  UQ -->|"GET /api"| C
  C --> API["Fastify<br/>routes → runCommand"]
  API --> D2["@onward/domain"]
  API --> M[("MongoDB rs0<br/>users, projects, sections, tasks, ops")]
  BK["backup"] --> M
```

### 5.2 Moduly a odpovědnosti

| Modul | Odpovědnost | Nesmí |
|---|---|---|
| `@onward/domain` | pravidla, výpočet změn, strom, počty | sahat na DB, DOM, síť, hodiny |
| `apps/api/routes` | HTTP: validace, autentizace, mapování na příkaz | obsahovat doménová pravidla |
| `apps/api/db` | transakce, před-obraz, revize, undo | rozhodovat o invariantech |
| `apps/web/api` | cache, optimistické mutace, chyby | vykreslovat UI |
| `apps/web/features` | obrazovky a interakce | počítat pravidla mimo doménu |
| `apps/web/ui` | přístupné primitivy, jen sémantické tokeny | znát data aplikace |

### 5.3 Životní cyklus požadavku (zápis)

1. Uživatel klikne → `useCommand.mutate(input)`.
2. `onMutate`: snapshot cache → doménový příkaz → `applyChanges` → UI se překreslí (< 16 ms).
3. `POST /api/...` → `requireUser` → zod → `runCommand` v transakci.
4. Server: načte stav (filtr `ownerId`) → stejný příkaz → `bulkWrite` → `rev + 1` → `ops` se `seq` → commit.
5. Odpověď `{opId, rev, changes}` → klient sloučí `changes` a uloží `lastOpId` → toast „Zpět“.
6. Chyba → rollback snapshotu, toast ⚠ s větou podle `code`.

Po implementaci popisuje skutečný stav report `ONWARD-REPORT-IMPLEMENTACE-MVP.md` (kap. 9 Výsledný aplikační model).
