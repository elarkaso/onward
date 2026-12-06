# Onward — report z implementace MVP (pro juniory a studenty)

Verze 1.0 · 4. 12. 2026 · navazuje na `ONWARD-VIZE.md`, `ONWARD-ARCHITEKTURA.md` a `ONWARD-IMPLEMENTACNI-PLAN-MVP.md`

Tento dokument vysvětluje, **co jsme postavili, proč to je postavené zrovna takhle a jak to funguje uvnitř**. Je psaný pro člověka, který zná základy JavaScriptu a chce pochopit celý stack: React na frontendu, Node.js (Fastify) na backendu a MongoDB v Dockeru. Každá kapitola začíná „proč“, potom ukazuje „jak“ na skutečném kódu z repozitáře.

![Seznam projektů (S1)](docs/screens/s1-projekty.webp)

![Projekt s otevřeným detailem úkolu (S2 + S3)](docs/screens/s2-s3-projekt-detail.webp)

---

## 1. Shrnutí v jednom odstavci

Onward je osobní seznam úkolů se strukturou **Projekt → Oddíl → Úkol → pod-úkoly**. Prohlížeč běží v Reactu, data drží MongoDB a mezi nimi stojí HTTP API ve Fastify. Nejdůležitější nápad celé architektury: **pravidla aplikace jsou napsaná jen jednou**, v balíčku `@onward/domain`, a stejný kód běží v prohlížeči (aby UI reagovalo okamžitě) i na serveru (aby data byla vždy správně). Každá akce jde vrátit tlačítkem „Zpět“ nebo `Ctrl+Z`.

### Jak to spustit

```bash
npm install                       # závislosti všech balíčků najednou (npm workspaces)
cp .env.example .env              # konfigurace pro vývoj
npm run session-key               # klíč pro šifrovanou cookie → secrets/session_key
npm run db:up                     # MongoDB v Dockeru (replica set kvůli transakcím)
npm run user:create -w apps/api -- --email ja@example.cz # heslo zadáš bez echa
npm run dev                       # API na :3000 + Vite na :5173 → otevři http://localhost:5173
```

Produkce: trvale zapiš `DOMAIN=onward.example.cz` do `.env` vedle `compose.yaml`, potom `docker compose up -d --build`. Caddy zařídí HTTPS certifikát. Web bez nastaveného názvu nenastartuje.

### Co je hotové

| Oblast | Stav |
|---|---|
| Fáze 1 — backend | 17 příkazů (UC-01 až UC-13), „Zpět“ (UC-14), přihlášení (UC-15), čtecí modely S1/S2/S4/D3, Docker Compose, zálohy |
| Fáze 2 — frontend | obrazovky S1–S4, dialogy D1–D4, klávesové zkratky, tažení myší i prstem, optimistické aktualizace, responzivita (desktop / tablet / mobil) |
| Fáze 3 — testy | 53 unit testů domény, 36 integračních testů API nad skutečnou MongoDB, 36 komponentových testů FE, 9 E2E testů v prohlížeči včetně kontroly přístupnosti (axe) |
| Fáze 4 — nice-to-haves | sepsané a seřazené v plánu (kap. 4), neimplementované |
| Fáze 5 — aplikační model | kap. 9 tohoto dokumentu |

> **Aktualizace:** fáze 4 se vede v `ONWARD-NICE-TO-HAVES.md` (číslování N1, N2, N4–N13, jiné než v tabulce plánu). Všechny položky jsou hotové, viz `ONWARD-REPORT-N1-N2.md` až `ONWARD-REPORT-N12-N13.md`.

---

## 2. Mapa repozitáře

```text
onward/
├─ package.json            ← kořen monorepa: workspaces + společné skripty (dev, test, e2e, lint)
├─ packages/
│  └─ domain/              ← @onward/domain: PRAVIDLA (čisté JS, žádná DB, žádný DOM)
│     ├─ src/
│     │  ├─ schemas.js     ← zod: jak smí vypadat vstupy (název 1–200 znaků, datum…)
│     │  ├─ state.js       ← stav projektu (mapy) a „sběrač změn“ ChangeSet
│     │  ├─ rank.js        ← pořadí položek (fractional indexing)
│     │  ├─ tree.js        ← práce se stromem: děti, potomci, předci, počty
│     │  ├─ moves.js       ← výpočet cíle přesunu (Alt+↑, Ctrl+], tažení…)
│     │  ├─ dates.js       ← „Dnes“, „Zítra“, „Po termínu · 12. 11.“ (od N8 jen druh termínu, viz níže)
│     │  └─ commands/      ← 17 příkazů: createTask, completeTask, moveTask…
│     └─ test/             ← unit testy (Vitest)
├─ apps/
│  ├─ api/                 ← backend: Fastify + MongoDB
│  │  ├─ src/
│  │  │  ├─ server.js      ← start procesu (připojení k DB, poslech na portu)
│  │  │  ├─ app.js         ← sestavení Fastify aplikace (použijí ji i testy)
│  │  │  ├─ config.js      ← proměnné prostředí
│  │  │  ├─ db/            ← transakce, před-obraz, „Zpět“, mapování dokumentů
│  │  │  ├─ routes/        ← HTTP trasy (jen „lepidlo“, žádná pravidla)
│  │  │  ├─ read-models/   ← agregace pro karty projektů
│  │  │  ├─ http/          ← chyby jako problem+json, validace
│  │  │  ├─ plugins/auth.js← šifrovaná session cookie
│  │  │  └─ cli/create-user.js
│  │  ├─ test/             ← integrační testy (Testcontainers = skutečná MongoDB)
│  │  └─ Dockerfile
│  └─ web/                 ← frontend: Vite + React (JSX)
│     ├─ src/
│     │  ├─ app/           ← router, layout (Shell, Sidebar), přihlášení
│     │  ├─ api/           ← fetch klient, cache, optimistické příkazy
│     │  ├─ features/      ← obrazovky a dialogy (projects, project, task-detail, …)
│     │  ├─ ui/            ← znovupoužitelné komponenty (Button, Checkbox, Dialog, …)
│     │  └─ styles/        ← tokens.css (generovaný) + global.css
│     └─ Dockerfile        ← build → Caddy
├─ e2e/                    ← Playwright testy celé aplikace v prohlížeči
├─ tokens/                 ← design tokeny (barvy, mezery) ve formátu DTCG JSON
├─ scripts/                ← build-tokens.js, session-key.js
├─ compose.yaml            ← produkční stack (mongo, api, web, backup)
├─ compose.dev.yaml        ← vývoj: jen MongoDB s portem na localhost
└─ Caddyfile               ← web server: statické soubory + proxy /api → API
```

**Monorepo s npm workspaces** znamená: jeden repozitář, víc balíčků, jedno `npm install`. Balíček `@onward/domain` se do `apps/api` i `apps/web` importuje jako běžná knihovna (`import { completeTask } from '@onward/domain'`), ale npm ho nalinkuje přímo ze složky `packages/domain`. Změna v doméně je tak okamžitě vidět na obou stranách, bez publikování.

---

## 3. Pojmy, bez kterých se dál neobejdeš

| Pojem | Polopatě | Kde v kódu |
|---|---|---|
| **ESM** | moderní moduly JavaScriptu: `import` / `export`. V `package.json` je `"type": "module"`. | všude |
| **Čistá funkce** | funkce, která jen počítá z argumentů a nic „nesahá“ (DB, síť, hodiny, DOM). Stejný vstup = stejný výstup, snadno se testuje. | `packages/domain/src/commands/*` |
| **Invariant** | pravidlo, které musí platit VŽDY, např. „hotový úkol má všechny potomky hotové“. Architektura je čísluje I1–I9. | komentáře v kódu `// I4` |
| **Příkaz (command)** | pojmenovaná akce uživatele s daty, např. `task.complete {id}`. Místo obecného „ulož dokument“ máme 17 konkrétních příkazů, protože každý hlídá svá pravidla. | `commands/index.js` |
| **Optimistická aktualizace** | UI se změní hned po kliknutí, jako by server už odpověděl. Když server odmítne, změna se vrátí. | `apps/web/src/api/useCommand.js` |
| **Transakce** | skupina zápisů do DB, která proběhne celá, nebo vůbec. MongoDB ji umí jen v **replica setu**, proto i v Dockeru běží „replica set o jednom uzlu“. | `apps/api/src/db/run-command.js` |
| **Fractional indexing** | pořadí jako řetězec (`"a0"`, `"a0V"`, `"a1"`). Mezi dva klíče jde vždy vložit třetí, takže přesun mění jen jeden dokument. | `packages/domain/src/rank.js` |
| **zod** | knihovna pro popis tvaru dat (schéma). Ověří vstup a vrátí srozumitelné chyby. | `packages/domain/src/schemas.js` |
| **Session cookie** | malý šifrovaný „průkaz“, který prohlížeč posílá s každým požadavkem. Server z něj pozná, kdo jsi. | `apps/api/src/plugins/auth.js` |
| **problem+json** | standardní formát chyby v HTTP API (RFC 9457): `{status, title, code}` | `apps/api/src/http/errors.js` |
| **Design token** | pojmenovaná hodnota designu (`--color-primary`). Komponenty nepíšou barvy natvrdo, jen tokeny. | `tokens/`, `styles/tokens.css` |

---

## 4. Doména `@onward/domain`: srdce aplikace

### 4.1 Proč samostatný balíček

Představ si, že klikneš na kruh u úkolu s pod-úkoly. Musí se stát tohle: úkol i všechny jeho otevřené pod-úkoly se označí jako hotové (invariant I4). Kdyby tohle pravidlo bylo napsané jednou v Reactu a podruhé v API, dřív nebo později by se rozešla. Proto je napsané **jednou**, jako čistá funkce, a volají ji obě strany:

```mermaid
flowchart LR
  subgraph FE["Prohlížeč"]
    C1["completeTask(stav z cache)"] --> UI["UI se překreslí hned"]
  end
  subgraph BE["Server"]
    C2["completeTask(stav z DB)"] --> DB[("zápis v transakci")]
  end
  D["@onward/domain<br/>completeTask()"] -.stejný kód.-> C1
  D -.stejný kód.-> C2
```

### 4.2 Stav a změny

Příkaz dostane **stav** projektu a vrátí **změny**. Stav jsou tři mapy (`Map` = slovník id → dokument):

```js
// packages/domain/src/state.js
{ projects: Map<id, Project>, sections: Map<id, Section>, tasks: Map<id, Task> }
```

Změny mají vždy stejný tvar, pro každou kolekci seznam dokumentů k uložení a seznam id ke smazání:

```js
{ tasks: { upsert: [ {…úkol po změně…} ], remove: [ 'id-smazaného' ] } }
```

Funkce `applyChanges(stav, změny)` z nich vyrobí **nový** stav. Starý zůstane netknutý (neměnnost, „immutability“). Díky tomu React i cache poznají, že se něco změnilo, prostým porovnáním referencí `stary !== novy`.

### 4.3 Anatomie příkazu na příkladu

```js
// packages/domain/src/commands/tasks.js (zkráceno)
export function completeTask(state, { id }, now) {
  const task = getTask(state, id);              // neexistuje? → DomainError('NOT_FOUND')
  assertActive(state, task.projectId);          // archivovaný projekt? → 'PROJECT_ARCHIVED' (I5)
  const iso = now.toISOString();                // čas přichází zvenku → funkce zůstává čistá
  const changes = new ChangeSet();
  for (const taskId of [id, ...descendantIds(state, id)]) {  // úkol + všichni potomci
    const current = state.tasks.get(taskId);
    if (!current.done) {                        // hotové potomky necháme být (zachová se jejich doneAt)
      changes.upsert('tasks', { ...current, done: true, doneAt: iso, updatedAt: iso });
    }
  }
  return changes.toJSON();
}
```

Všimni si tří věcí:

1. **Žádné `await`, žádná DB.** Funkce jen počítá.
2. **Čas je parametr `now`.** Kdyby si funkce sama zavolala `new Date()`, test by nemohl ověřit přesnou hodnotu `doneAt`.
3. **Chyby jsou `DomainError` s kódem.** API z kódu udělá HTTP stav (`PROJECT_ARCHIVED` → 409), frontend z něj udělá českou větu.

Všechny příkazy jsou zapsané v registru `COMMANDS` a volají se přes jediný vstupní bod:

```js
// packages/domain/src/commands/index.js
export function executeCommand(type, state, rawInput, now) {
  const input = parseInput(type, rawInput);            // 1) zod ověří a očistí vstup (ořez mezer…)
  return { input, changes: COMMANDS[type].run(state, input, now) };  // 2) čistá funkce
}
```

### 4.4 Jak se hlídají invarianty

| Invariant | Kde | Jak |
|---|---|---|
| I1 projekt má aspoň 1 oddíl | `createProject`, `deleteSection` | nový projekt vzniká s oddílem „Úkoly“, poslední oddíl smazat nejde (`LAST_SECTION`) |
| I2 podstrom patří do oddílu kořene | `moveTask` | při změně oddílu přepíše `sectionId` a `projectId` všech potomků |
| I3 žádné cykly | `moveTask` | cíl uvnitř vlastního podstromu → `MOVE_INTO_SELF` |
| I4 hotový = hotový podstrom | `completeTask` dolů, `reopenTask` / `createTask` / `moveTask` nahoru | `reopenDoneAncestors()` znovu otevře hotové předky |
| I5 archiv je jen pro čtení | každý zapisující příkaz | `assertActive()` |
| I6 název je povinný | `schemas.js` | `z.string().trim().min(1)` |
| I7 pořadí | `rank.js` | `rankAfter(sourozenci, afterId)` |
| I8 jen vlastník | API | každý dotaz do DB filtruje `ownerId` |
| I9 „Zpět“ jen poslední akce | API | čítač operací `seq` |

### 4.5 Pořadí bez přečíslování (`rank.js`)

Klasické řešení „pozice 1, 2, 3…“ má problém: přesunem položky na začátek se musí přečíslovat všechny ostatní. Fractional indexing generuje řetězce, mezi které jde vždy vložit další:

```text
"a0"  "a1"          → vložit mezi:  "a0V"
"a0"  "a0V"  "a1"   → vložit mezi "a0" a "a0V": "a0G"
```

Naše funkce `rankAfter(siblings, afterId)` přijímá pozici třemi způsoby: `afterId` chybí = na konec, `null` = na začátek, id = hned za tohoto sourozence. Pokud dvě zařízení vytvoří stejný klíč, pořadí rozhodne `_id` (`compareRank`), takže je vždy jednoznačné.

### 4.6 Strom (`tree.js`)

Úkoly jsou v DB uložené **plochě** (každý zná jen `parentId`). Strom se skládá až v paměti. Index „rodič → seřazené děti“ se počítá jednou pro každou verzi mapy úkolů a ukládá do `WeakMap`:

```js
const childIndexCache = new WeakMap();   // klíč = mapa úkolů; když mapa zanikne, zanikne i záznam
function childIndex(state) {
  let index = childIndexCache.get(state.tasks);
  if (!index) { /* projdi úkoly, seskup podle rodiče, seřaď podle rank */ }
  return index;
}
```

Protože mapy jsou neměnné, nová verze stavu = nová mapa = nový index. Starý index nikdy „nezastará“. Nad indexem stojí funkce, které používá UI: `childProgress` (ukazatel `1/3`), `sectionOpenCount` (počet v hlavičce oddílu), `splitTopLevel` (otevřené vs. „Dokončené (n)“), `visibleRows` (řádky v pořadí vykreslení pro klávesnici).

---

## 5. Backend (`apps/api`)

### 5.1 Cesta jednoho požadavku

```mermaid
sequenceDiagram
  participant B as Prohlížeč
  participant F as Fastify
  participant R as runCommand
  participant D as @onward/domain
  participant M as MongoDB
  B->>F: POST /api/tasks/:id/complete (cookie)
  F->>F: requireUser: cookie → userId (jinak 401)
  F->>R: commandHandler('task.complete')
  R->>R: parseInput (zod), jinak 400
  R->>M: START TRANSAKCE
  R->>M: najdi projekt úkolu (filtr ownerId)
  R->>M: načti projekt, oddíly, úkoly
  R->>D: executeCommand → changes
  R->>R: beforeImage (stav dotčených dokumentů PŘED změnou)
  R->>M: bulkWrite změn
  R->>M: projects.rev + 1
  R->>M: users.opSeq + 1, ops.insert {before, seq}
  R->>M: COMMIT
  R-->>B: 200 {opId, rev, changes}
```

### 5.2 Trasy jsou jen „lepidlo“

Trasa neobsahuje žádné pravidlo. Řekne jen, **který příkaz** spustit a **které projekty** k tomu načíst:

```js
// apps/api/src/routes/tasks.js
app.post('/api/tasks/:id/complete', guarded, commandHandler(app, 'task.complete', scope.task));
app.post('/api/tasks/:id/move',     guarded, commandHandler(app, 'task.move',     scope.taskMove));
```

`scope.task` najde projekt, do kterého úkol patří. `scope.taskMove` najde dva projekty (zdroj i cíl), protože úkol jde přesunout i do jiného projektu. Proč architektura nemá obecné `PATCH /api/tasks/:id {parentId}`? Protože by to obešlo invarianty I2–I4: kdokoli by mohl úkol „přesunout“ změnou jednoho pole bez přepsání podstromu.

### 5.3 Transakce a `runCommand`

Soubor `apps/api/src/db/run-command.js` je nejdůležitější soubor backendu. Zjednodušeně:

```js
return client.withSession((session) =>
  session.withTransaction(async () => {
    const scope = await resolveScope(parsed, session);               // které projekty?
    const state = await loadProjectState(db, ownerId, scope, session); // načti je (jen vlastníkovy)
    const { changes } = executeCommand(type, state, parsed, now);     // STEJNÁ funkce jako v prohlížeči
    const before = beforeImage(state, changes, ownerId);              // podklad pro „Zpět“
    await writeChanges(db, ownerId, changes, session, state);         // bulkWrite
    const projects = await bumpRevisions(db, ownerId, affected.live, session); // rev + 1
    const opId = await recordOperation(db, session, { … before … });  // záznam operace
    return { opId, rev, changes };
  }, TX_OPTIONS),
);
```

**Proč `rev + 1`?** Představ si dvě zařízení. Na mobilu přidáš pod-úkol k rodiči, na desktopu ve stejnou chvíli rodiče dokončíš. Obě transakce si přečtou stav, ve kterém je rodič otevřený, a obě zapíšou. Výsledek: hotový rodič s otevřeným dítětem, porušený I4. Tomu se říká *write skew*. Protože obě transakce zvyšují `rev` **stejného** dokumentu projektu, MongoDB jednu z nich odmítne jako konflikt a `withTransaction` ji zopakuje nad čerstvými daty. Integrační test `completing a parent while a subtask is added keeps I4` to ověřuje.

**Past, na kterou jsme narazili:** v jedné transakci nesmí běžet dotazy souběžně (`Promise.all`). MongoDB pak vrátí chybu *„Only servers in a sharded cluster can start a new transaction at the active transaction number“*. Proto `loadProjectState` čte kolekce postupně.

**Proč `insertOne` pro nové dokumenty?** Id generuje klient. Kdyby server pro nový úkol použil `replaceOne(…, {upsert: true})` a klient poslal id cizího dokumentu, mohl by ho přepsat. `insertOne` místo toho skončí chybou duplicitního klíče (409). Test `a client-chosen id that already belongs to someone else is rejected` to hlídá.

### 5.4 Mapování dokumentů (`db/mapping.js`)

Doména pracuje s čistým JSON: časy jako ISO řetězce, bez `ownerId`. V DB jsou časy typu `Date` (kvůli TTL indexu) a každý dokument má `ownerId`. Převod dělají dvě malé funkce `toDb(doc, ownerId)` a `fromDb(doc)`. Je to vzor „anti-corruption layer“: databázové detaily neprosakují do domény.

### 5.5 „Zpět“ (`db/undo.js`)

Každá operace si uloží **před-obraz**: seznam dotčených dokumentů ve stavu před změnou. `doc: null` znamená „tenhle dokument operace vytvořila“.

```json
{ "_id": "op…", "seq": 42, "type": "task.delete",
  "before": [ { "c": "tasks", "_id": "t1", "doc": { "…celý úkol…" } },
              { "c": "tasks", "_id": "t2", "doc": { "…jeho pod-úkol…" } } ] }
```

Undo v transakci: (1) najde poslední operaci vlastníka podle `seq`, (2) pokud to není ta požadovaná nebo už byla vrácena, odpoví `409 UNDO_STALE`, (3) dokumenty s `doc` vrátí přes `replaceOne(upsert)`, dokumenty s `doc: null` smaže. Jeden obecný mechanismus tak umí vrátit všech 16 typů operací. Operace se samy smažou po 24 hodinách (TTL index na `ops.at`).

> **Aktualizace (N6):** úklid od N6 řídí pole `expiresAt` (TTL index `{expiresAt: 1}`): smazání (`task.delete`, `section.delete`, `project.delete`) zůstávají 30 dní kvůli koši, ostatní operace 24 h. Přibyly i vratné operace `data.import` (N2) a `trash.restore` (N6).

Proč čítač `seq` a ne čas `at`? Dvě operace ve stejné milisekundě by se podle času nedaly seřadit. Čítač na dokumentu uživatele navíc zapisuje každá operace, takže zápisy jednoho uživatele se serializují.

### 5.6 Čtecí model pro karty projektů

Karta v S1 ukazuje „9 otevřených · 3 oddíly“, průběh „7 z 16 hotovo“ a „1 po termínu“. Místo načítání všech úkolů to spočítá jedna agregace v MongoDB (`read-models/project-summaries.js`):

```js
{ $group: {
    _id: '$projectId',
    open:     count({ $and: [isTop, isOpen] }),                    // úkoly nejvyšší úrovně
    overdue:  count({ $and: [isOpen, hasDue, { $lt: ['$due', today] }] }),
    nearestDue: { $min: { $cond: [{ $and: [isOpen, hasDue] }, '$due', null] } },
} }
```

Pozor na detail: v BSON platí `null < "2026-12-04"`, takže bez podmínky `hasDue` by se úkoly bez termínu počítaly jako „po termínu“. Parametr `today` posílá klient, protože „dnes“ závisí na časovém pásmu uživatele, ne serveru.

### 5.7 Přihlášení a bezpečnost

| Opatření | Proč |
|---|---|
| hash hesla `argon2id` (`@node-rs/argon2`) | heslo se nikde neukládá v čitelné podobě. Argon2 je záměrně pomalý, hádání je drahé. |
| ověření „falešného“ hashe u neexistujícího e-mailu | odpověď trvá stejně dlouho, útočník časem nezjistí, které e-maily existují |
| šifrovaná cookie `@fastify/secure-session` | server si session nepamatuje, je celá v cookie, zašifrovaná klíčem serveru |
| `HttpOnly` | JavaScript stránky cookie nepřečte (XSS ji neukradne) |
| `SameSite=Strict` + stejný původ přes Caddy | cizí web nemůže poslat požadavek s naší cookie (CSRF) |
| rate-limit 10 / 15 min na IP + e-mail | omezuje hádání hesla |
| filtr `ownerId` v každém dotazu, 404 místo 403 | cizí data nejsou vidět a ani se nedá zjistit, že existují (I8) |
| `@fastify/helmet` | bezpečnostní HTTP hlavičky |

> **Aktualizace (N11):** cookie nese i verzi přihlášení (`sv`), kterou server při každém požadavku porovná s `users.sessionVersion`; změna hesla nebo „Odhlásit ostatní zařízení“ tak ostatní cookie odvolá. K limitu na IP + e-mail přibyl limit na samotnou IP (5 × `LOGIN_RATE_LIMIT`, výchozí 50 / 15 min) a díky `TRUST_PROXY` API za Caddy vidí skutečnou IP klienta. Viz `ONWARD-REPORT-N10-N11.md`, kap. 3.2 a 3.4.

### 5.8 Chyby

Všechny chyby mají stejný tvar (RFC 9457) a strojový `code`:

```json
{ "type": "about:blank", "title": "Conflict", "status": 409, "code": "LAST_SECTION" }
```

Frontend zobrazuje text podle `code` (`apps/web/src/errors.js`). Díky tomu se API nemusí měnit, až přijde angličtina.

> **Aktualizace (N8):** texty jsou od N8 v katalogu `apps/web/src/i18n/messages/common.js` (`error.<CODE>`), `errors.js` je jen vyhledá.

---

## 6. Frontend (`apps/web`)

### 6.1 Stavební kameny

| Knihovna | K čemu | Kde |
|---|---|---|
| React 19 + JSX | komponenty UI | všude |
| Vite | dev server (s proxy `/api` → `:3000`) a build | `vite.config.js` |
| React Router | stav v URL: `/`, `/archiv`, `/p/:id`, `/p/:id/u/:taskId` | `app/router.jsx` |
| TanStack Query | cache dat ze serveru, mutace, obnovení po návratu na kartu | `api/` |
| Zustand | malý globální stav: toast, `lastOpId`, vypínač zkratek | `features/undo/store.js`, `features/shortcuts/settings.js` |
| React Aria Components | přístupné dialogy, menu, tlačítka (fokus, Esc, ARIA) | `ui/` |
| dnd-kit | tažení myší, prstem (300 ms) i klávesnicí | `features/project/dnd.jsx` |
| tinykeys | klávesové zkratky | `features/shortcuts/useShortcuts.js` |
| CSS Modules + tokeny | styly bez kolizí názvů, barvy jen přes `var(--color-…)` | `*.module.css` |

### 6.2 Cache drží doménový stav, ne JSON

Data projektu se po stažení hned převedou na doménový stav:

```js
// apps/web/src/api/queries.js
queryFn: async () => {
  const data = await api.get(`/api/projects/${id}`);
  return createState({ projects: [data.project], sections: data.sections, tasks: data.tasks });
},
structuralSharing: false,  // mapy nesmí TanStack „slučovat“, každá změna = nový objekt
```

Komponenty pak volají stejné funkce jako server: `splitTopLevel(state, sectionId)`, `childProgress(state, taskId)`. Počty v UI a na serveru proto vždy sedí.

### 6.3 Optimistický příkaz krok za krokem (`api/useCommand.js`)

Komponenta volá jednoduše:

```js
const run = useCommand();
run('task.complete', { id: task._id }, { message: 'Dokončeno' });
```

Uvnitř se stane:

```mermaid
sequenceDiagram
  participant K as Komponenta
  participant U as runCommand
  participant Q as Cache (TanStack Query)
  participant S as Server
  K->>U: run('task.complete', {id})
  U->>Q: snapshot (pro případ chyby)
  U->>U: executeCommand(stav z cache) → changes
  U->>Q: applyChanges → UI se překreslí HNED
  U->>S: POST /api/tasks/:id/complete
  alt úspěch
    S-->>U: {opId, changes}
    U->>Q: sloučí changes ze serveru (server má poslední slovo)
    U->>U: lastOpId = opId, toast „Dokončeno · Zpět“
  else chyba
    S-->>U: 409 PROJECT_ARCHIVED
    U->>Q: vrátí snapshot
    U->>U: toast ⚠ s českou větou
  end
```

Dva detaily, které začátečník snadno přehlédne:

- **`scope: { id: projectId }`.** Mutace jednoho projektu se odesílají v pořadí, ve kterém je uživatel udělal. Když přidáš úkol a hned ho dokončíš, „dokonči“ nepředběhne „vytvoř“.
- **Id generuje klient** (`crypto.randomUUID()`). Nový úkol má id ještě před odpovědí serveru, takže ho jde hned dokončit nebo přesunout.

### 6.4 Klávesnice a přístupnost

- **Roving tabindex.** Celý seznam úkolů je jedna zastávka klávesy `Tab` (`tabIndex=0` má jen řádek s fokusem, ostatní `-1`). Uvnitř se chodí šipkami nebo `J/K`. Proto se aplikace dá ovládat klávesnicí bez desítek Tabů.
- **ARIA strom.** Každý oddíl je `role="tree"` pojmenovaný nadpisem oddílu. Řádek je `treeitem` s `aria-level`, `aria-expanded` a `aria-selected`.
- **Zkratky přes jeden obal.** `useShortcuts` ignoruje textová pole a otevřené dialogy a respektuje vypínač jednoklávesových zkratek (WCAG 2.1.4).
- **Význam nikdy jen barvou.** Priorita má vykřičníky i slovo, „Po termínu“ má ikonu hodin i text.
- **Label in Name (WCAG 2.5.3).** E2E test s axe našel, že přístupné jméno řádku (jen název) neobsahovalo viditelné štítky. Opraveno: jméno řádku = název + štítky (`aria-labelledby` na oba prvky) a text jen pro čtečky stojí až za viditelným.

### 6.5 Tokeny a téma

`npm run tokens` přečte `tokens/*.json` a vygeneruje `apps/web/src/styles/tokens.css`:

```css
:root { --red-600: #C62828; --space-4: 16px; … }                       /* paleta */
[data-theme="onward-red-light"] { --color-primary: var(--red-600); … }  /* význam */
```

Skript zároveň spočítá kontrast všech 43 párů z `contrast-pairs.json` pro každé téma. Téma, které nesplní WCAG AA, build zastaví. Komponenty používají jen sémantické proměnné (`var(--color-primary)`), takže tmavé téma (fáze 4) znamená přepnout atribut `data-theme`, bez úprav komponent.

---

## 7. Testy

### 7.1 Testovací pyramida

| Úroveň | Počet | Nástroj | Co ověřuje | Spuštění | Doba |
|---|---|---|---|---|---|
| Unit — doména | 53 | Vitest | každý příkaz a invariant, pořadí, strom, počty, cíle přesunu, popisky termínů | `npm test -w packages/domain` | < 1 s |
| Integrační — API | 36 | Vitest + Testcontainers | HTTP trasy nad skutečnou MongoDB: přihlášení, I5, I8, I9, undo všech typů operací, idempotence, souběh transakcí, problem+json | `npm test -w apps/api` (potřebuje Docker) | ~ 8 s |
| Komponentové — FE | 36 | Vitest + Testing Library (jsdom) | Checkbox, řádek úkolu (štítky, ARIA), řádek přidání (Enter / Esc / Tab), počty v D2, optimistika a rollback v `useCommand`, zkratky | `npm test -w apps/web` | ~ 1 s |
| E2E | 9 | Playwright + axe | toky z vize v reálném prohlížeči: přihlášení, projekt, úkoly, pod-úkol, dokončení + Zpět, klávesnice, přesun, detail, archiv, mobil 390 px, WCAG 2.2 AA | `npm run e2e` (běží MongoDB) | ~ 15 s |

Všechno najednou kromě E2E: `npm test`.

### 7.2 Jak číst unit test domény

```js
// packages/domain/test/tasks.test.js
it('reopening a subtask reopens all done ancestors, siblings stay done', () => {
  const w = tree();                                  // Root → Child 1 → Grandchild, Root → Child 2
  w.run('task.complete', { id: id('Root') });        // vše hotové
  w.run('task.reopen', { id: id('Grandchild') });    // znovu otevřu vnuka
  expect(w.get('Grandchild').done).toBe(false);
  expect(w.get('Child 1').done).toBe(false);         // předci se otevřeli (I4 nahoru)
  expect(w.get('Root').done).toBe(false);
  expect(w.get('Child 2').done).toBe(true);          // sourozenec zůstal hotový
});
```

Pomocná třída `World` (`test/fixtures.js`) staví stav **skutečnými příkazy**, stejně jako aplikace. Testy proto neověřují vymyšlená data, ale reálné sekvence akcí. Funkce `id('Root')` vyrobí z názvu stálé UUID, aby se testy dobře četly.

Poučení z praxe: první verze `id()` brala prvních 6 znaků názvu, takže `'Child 1'` a `'Child 2'` dostaly stejné id a testy padaly ze záhadného důvodu. Teď se id počítá z hashe SHA-1.

### 7.3 Integrační testy se skutečnou databází

`apps/api/test/global-setup.js` spustí v Dockeru MongoDB (`@testcontainers/mongodb` sám založí replica set) a předá testům adresu. Každý testovací soubor má vlastní databázi. Aplikace se volá bez sítě přes `app.inject()`, což je metoda Fastify pro simulované požadavky:

```js
const client = await ctx.signUp();                       // uživatel + přihlášení
const { sectionId } = await client.createProject();
const task = await client.createTask(sectionId, 'A');
const res = await client.post(`/api/tasks/${task}/complete`);
expect(res.statusCode).toBe(200);
```

Proč ne „mock“ databáze? Transakce, `bulkWrite`, agregace a konflikty souběžných zápisů se dají spolehlivě ověřit jen na skutečné MongoDB.

### 7.4 E2E testy

`playwright.config.js` spustí vlastní API (port 3100, databáze `onward_e2e`) a Vite (port 5174), takže vývojová data zůstanou nedotčená. Testy hledají prvky podle **role a jména**, stejně jako čtečka obrazovky:

```js
await page.getByRole('checkbox', { name: 'Dokončit: Domluvit elektrikáře' }).click();
await expect(toast(page)).toContainText('Dokončeno včetně 1 pod-úkolu');
await toast(page).getByRole('button', { name: 'Zpět' }).click();
```

Když test nenajde tlačítko podle jména, je to často skutečná chyba přístupnosti, ne chyba testu. E2E testy během vývoje odhalily dvě skutečné chyby: český tvar „včetně 1 pod-úkol“ (správně „pod-úkolu“) a porušení WCAG 2.5.3 u řádků úkolů. Obě jsou opravené.

---

## 8. Docker a provoz

```mermaid
flowchart LR
  U["Uživatel<br/>HTTPS"] --> C["web<br/>Caddy: statika + TLS"]
  C -->|"/api/*"| A["api<br/>Node 24, Fastify"]
  A --> M[("mongo<br/>replica set rs0")]
  B["backup<br/>mongodump denně, 14 dní"] --> M
```

| Služba | Obraz | Poznámka |
|---|---|---|
| `mongo` | `mongo:8.0` | healthcheck při prvním startu založí replica set. Port v produkci není publikovaný. |
| `api` | `apps/api/Dockerfile` | `node:24-alpine`, jen produkční závislosti, běží pod uživatelem `node` |
| `web` | `apps/web/Dockerfile` | dvoufázový build: Node sestaví statické soubory, výsledný obraz je jen Caddy |
| `backup` | `mongo:8.0` | `mongodump --gzip` do `./backup` |

Ověřeno: celý stack se postavil a nastartoval (`docker compose up --build --wait`), přihlášení přes `https://localhost/api` prošlo a SPA vrací `index.html` i pro hluboké odkazy (`/p/…`).

**Pozor na MongoDB a nové jádro Linuxu:** MongoDB 8.0.x starší než 8.0.37 na jádře 6.19–7.0.x (Ubuntu `7.0.0-XX-generic`) odmítne nastartovat s hláškou *„Linux kernel versions 6.19 and newer has a known incompatibility“*. Řešení: aktuální obraz (`docker pull mongo:8.0`). Viz [release notes MongoDB 8.0](https://www.mongodb.com/docs/manual/release-notes/8.0/).

---

## 9. Výsledný aplikační model hotového MVP (fáze 5)

> **Aktualizace:** kapitola popisuje stav po MVP. Později přibyly trasy `/dnes`, `/nadchazejici`, `/hledat` (N4, N5), `/kos` (N6), `/registrace` a `/ucet` (N11); endpointy `GET /api/export`, `GET /api/projects/:id/export.csv`, `POST /api/import` (N2), `GET /api/views/today|upcoming`, `GET /api/search` (N4, N5), `/api/trash…` (N6), `GET /api/auth/config`, `POST /api/auth/register`, `POST /api/auth/password`, `POST /api/auth/sessions/revoke`, `DELETE /api/auth/account` (N11); indexy `tasks {ownerId, done, due}` a `{ownerId, parentId}` (N4), `ops {ownerId, type, at}` a TTL `{expiresAt}` (N6); pole `users.sessionVersion` (N11). Popisky termínů skládá od N8 frontend (`apps/web/src/i18n/dates.js`), doména vrací jen `dueKind`.

### 9.1 Vrstvy a závislosti

```mermaid
flowchart TB
  subgraph WEB["apps/web"]
    R["app/ — router, Shell, AuthGate"] --> F["features/ — S1–S4, D1–D4, zkratky, undo"]
    F --> UI["ui/ — přístupné primitivy"]
    F --> API["api/ — client, queries, useCommand, cache"]
  end
  subgraph SRV["apps/api"]
    RT["routes/ — HTTP lepidlo"] --> DB["db/ — runCommand, undo, mapping"]
    RT --> RM["read-models/ — agregace S1"]
    RT --> PL["plugins/auth, http/errors"]
  end
  DOM["packages/domain<br/>schemas · state · rank · tree · moves · dates · commands"]
  API --> DOM
  F --> DOM
  DB --> DOM
  API -->|"HTTP JSON + cookie"| RT
  DB --> MDB[("MongoDB<br/>users · projects · sections · tasks · ops")]
  RM --> MDB
```

Šipky vedou jen jedním směrem: **doména nezávisí na ničem**. To je důvod, proč jde testovat za méně než sekundu a proč ji můžou sdílet obě strany.

### 9.2 Odpovědnosti modulů

| Modul | Odpovídá za | Nesmí |
|---|---|---|
| `@onward/domain` | pravidla, výpočet změn, strom, počty, cíle přesunů, popisky termínů | sahat na DB, DOM, síť, hodiny |
| `apps/api/routes` | HTTP: autentizace, mapování požadavku na příkaz | obsahovat doménová pravidla |
| `apps/api/db` | transakce, před-obraz, revize, „Zpět“, převod dokumentů | rozhodovat o invariantech |
| `apps/api/read-models` | rychlé souhrny pro přehledy | měnit data |
| `apps/web/api` | cache, optimistické mutace, chyby, mapování příkazu na HTTP | vykreslovat UI |
| `apps/web/features` | obrazovky, interakce, zkratky | počítat pravidla mimo doménu |
| `apps/web/ui` | přístupné komponenty, jen sémantické tokeny | znát data aplikace |

### 9.3 Datový model (MongoDB)

| Kolekce | Klíčová pole | Indexy |
|---|---|---|
| `users` | `email`, `passwordHash`, `opSeq` | `{email}` unique |
| `projects` | `ownerId`, `name`, `rank`, `status`, `archivedAt`, `rev` | `{ownerId, status, rank}` |
| `sections` | `ownerId`, `projectId`, `name`, `rank`, `collapsed` | `{ownerId, projectId, rank}` |
| `tasks` | `ownerId`, `projectId`, `sectionId`, `parentId`, `rank`, `title`, `done`, `doneAt`, `priority`, `due`, `note` | `{ownerId, projectId}` |
| `ops` | `ownerId`, `seq`, `type`, `at`, `projectIds`, `before[]`, `undoneAt` | `{ownerId, seq: -1}`, TTL `{at}` 24 h |

### 9.4 Kontrakt API

| Skupina | Endpointy |
|---|---|
| Přihlášení | `POST /api/auth/login`, `POST /api/auth/logout`, `GET /api/auth/me` |
| Čtení | `GET /api/projects?status=&today=&include=sections`, `GET /api/projects/:id` |
| Projekty | `POST /api/projects`, `PATCH /api/projects/:id`, `POST …/move`, `…/archive`, `…/restore`, `DELETE /api/projects/:id` |
| Oddíly | `POST /api/projects/:id/sections`, `PATCH /api/sections/:id` (`{name}` nebo `{collapsed}`), `POST …/move`, `DELETE /api/sections/:id` |
| Úkoly | `POST /api/tasks`, `PATCH /api/tasks/:id`, `POST …/complete`, `…/reopen`, `…/move`, `DELETE /api/tasks/:id` |
| Zpět, zdraví | `POST /api/ops/:opId/undo`, `GET /api/health` |

Odpověď zápisu: `{opId, rev: {projectId: číslo}, changes}`. Chyba: problem+json s `code`.

### 9.5 Životní cyklus zápisu

1. Uživatel klikne → `run(type, input)`.
2. Prohlížeč: snapshot cache → doménový příkaz → `applyChanges` → UI se překreslí.
3. `POST /api/…` → cookie → zod → `runCommand` v transakci.
4. Server: načte stav (jen vlastníkův) → stejný příkaz → `bulkWrite` → `rev + 1` → operace se `seq` → commit.
5. Odpověď `{opId, changes}` → prohlížeč sloučí změny, uloží `lastOpId`, ukáže toast „Zpět“.
6. Chyba → návrat snapshotu, toast ⚠ s větou podle `code`.

---

## 10. Odchylky od architektury a známá omezení

| Co | Rozhodnutí | Proč |
|---|---|---|
| validace v API | vlastní helper místo `fastify-type-provider-zod` | provider vyžaduje swagger jako peer závislost |
| tokeny | vlastní skript místo Style Dictionary | vize to připouští, ~150 řádků bez závislosti |
| poslední operace | čítač `seq` místo času `at` | jednoznačné pořadí i ve stejné milisekundě |
| pozice `afterId` | chybí = konec, `null` = začátek | jinak nejde přesunout na první místo |
| `CreateProject` | navíc `sectionId` | optimistický oddíl má stejné id jako na serveru |
| termín v detailu | nativní `<input type="date">` | zobrazení data řídí jazyk prohlížeče |
| vnitřní tlačítka řádku | nejsou zastávkou Tabu | klávesnice ovládá řádek zkratkami (roving tabindex); myš tlačítka |
| toast „Zpět“ | ukáže se po potvrzení serveru | `opId` vznikne až na serveru, samotná změna v UI je okamžitá |

Neověřeno: dlouhý stisk na skutečném dotykovém zařízení (kód existuje, testovala se myš a emulace mobilu v Playwrightu). Optimistický přesun do jiného projektu počítá pořadí, jako by byl cílový oddíl prázdný. Server spočítá správné pořadí a cache cílového projektu se znovu načte.

---

## 11. Cvičení: jak přidat novou funkci (návod krok za krokem)

Příklad: chceme u úkolu nové pole **„odhad v minutách“** (`estimate`). Projdeš tím celý stack:

1. **Schéma** (`packages/domain/src/schemas.js`): přidej `estimate: z.number().int().min(0).max(10_000).nullable().optional()` do `task.create` a `task.update`.
2. **Příkaz** (`commands/tasks.js`): v `createTask` doplň `estimate: estimate ?? null`. `updateTask` pole převezme sám, protože kopíruje všechna poslaná pole.
3. **Unit test** (`packages/domain/test/tasks.test.js`): ověř výchozí `null` a že `task.update` mění jen `estimate`.
4. **API**: nic. Trasa jen předává tělo příkazu, validaci dělá doména. Tohle je výhoda architektury s příkazy.
5. **Integrační test** (`apps/api/test/commands.test.js`): `PATCH /api/tasks/:id {estimate: 30}` → `GET` vrátí 30.
6. **FE mapování** (`apps/web/src/api/http.js`; **od TS18** `packages/domain/src/commands/http.js`, `COMMAND_HTTP`): v `task.create` přidej `estimate: i.estimate` do těla (`task.update` posílá všechna pole). Zapomenuté pole odhalí test kontraktu `apps/api/test/contract.test.js`, když do jeho kroku `task.create` přidáš `estimate`.
7. **UI** (`features/task-detail/TaskDetail.jsx`): pole s `<label>` a uložením přes `actions.update(id, { estimate })`. Štítek v `TaskMeta`.
8. **Komponentový test**: štítek se zobrazí a má čitelné jméno.
9. Spusť `npm test` a `npm run e2e`.

Za zmínku stojí krok 4: přidání atributu nevyžaduje migraci databáze (MongoDB je bez pevného schématu) ani změnu backendu.

---

## 12. Slovníček příkazů npm

| Příkaz | Co dělá |
|---|---|
| `npm run dev` | vygeneruje tokeny, spustí API (`node --watch`) a Vite |
| `npm run db:up` | MongoDB v Dockeru pro vývoj |
| `npm run tokens` | `tokens/*.json` → `tokens.css` + kontrola kontrastu |
| `npm run session-key` | klíč šifrované cookie |
| `npm run user:create -w apps/api -- --email …` | založí účet nebo změní heslo; heslo čte z terminálu bez echa nebo ze stdin |
| `npm test` | unit + integrační + komponentové testy |
| `npm run e2e` | Playwright E2E (běží MongoDB) |
| `npm run lint` / `npm run format` | ESLint / Prettier |
