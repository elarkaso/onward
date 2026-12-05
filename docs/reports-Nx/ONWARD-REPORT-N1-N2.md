# Onward — report z implementace N1 (tmavé téma) a N2 (export / import JSON + CSV)

Verze 1.0 · 4. 12. 2026 · navazuje na `ONWARD-NICE-TO-HAVES.md` (v1.1) a `ONWARD-REPORT-IMPLEMENTACE-MVP.md`

Report je psaný stejně jako report MVP: nejdřív „proč“, potom „jak“ na skutečném kódu. Předpokládá, že znáš kapitoly 3–6 reportu MVP (doména, příkazy, transakce, optimistická cache).

## 1. Shrnutí

| Položka | Co uživatel dostal | Kde to najde |
|---|---|---|
| **N1** Tmavé téma | volba **Systém / Světlé / Tmavé**. „Systém“ sleduje nastavení operačního systému i za běhu. Volba se pamatuje v zařízení. | navigace → **Vzhled a zkratky** (dialog D4), nabídka projektu → **Vzhled a klávesové zkratky** |
| **N2** Export | záloha všech dat do **JSON**, jeden projekt do **CSV** (formát Todoistu) | navigace → **Import a export**, nabídka projektu → **Exportovat do CSV** |
| **N2** Import | záloha z Onwardu (JSON) nebo projekt z jiné aplikace (CSV) jako **nové** projekty, s náhledem a upozorněními předem. Celý import jde vrátit tlačítkem „Zpět“ nebo `Ctrl+Z`. | navigace → **Import a export** |

| Kontrola | Výsledek |
|---|---|
| Unit testy domény | 80/80 (z toho 27 nových pro import a export) |
| Integrační testy API (skutečná MongoDB) | 46/46 (10 nových) |
| Komponentové testy FE | 50/50 (14 nových) |
| E2E v prohlížeči | 14/14 (5 nových, včetně kontroly axe WCAG 2.2 AA v tmavém tématu) |
| ESLint, build | čisté |

## 2. N1 — tmavé téma

### 2.1 Proč to bylo „malé“

Tmavé téma bylo navržené už ve vizi (kap. 7.3) a skript `scripts/build-tokens.js` ho od začátku generuje do `tokens.css`, včetně ověření kontrastu všech 43 párů. Komponenty používají jen sémantické proměnné (`var(--color-primary)`), nikdy hex barvy. Přepnutí tématu je proto jen změna jednoho atributu:

```html
<html data-theme="onward-red-dark">   <!-- všechny var(--color-…) se přemapují -->
```

Tohle je praktický důkaz, proč se vyplatí tokeny od prvního dne: **žádná komponenta se kvůli tmavému tématu neměnila.**

### 2.2 Tři části řešení

```mermaid
flowchart LR
  LS[("localStorage<br/>onward.theme")] --> H["inline skript v index.html<br/>(před prvním vykreslením)"]
  LS --> Z["Zustand store<br/>useThemeStore"]
  Z --> S["useThemeSync()<br/>+ matchMedia"]
  S --> A["html data-theme"]
  H --> A
  U["ThemeSwitcher<br/>(radiogroup v D4)"] --> Z
```

1. **Stav volby** (`apps/web/src/features/theme/theme.js`): Zustand store s middlewarem `persist`. Ten sám ukládá stav do `localStorage` pod klíč `onward.theme`. Volba patří zařízení, ne účtu: telefon v noci a monitor v kanceláři často chtějí jiné téma.
2. **Výpočet tématu** je čistá funkce, takže se snadno testuje:

   ```js
   export function resolveTheme(preference, systemDark) {
     if (preference === 'dark') return THEMES.dark;
     if (preference === 'light') return THEMES.light;
     return systemDark ? THEMES.dark : THEMES.light;   // 'system'
   }
   ```

   Hook `useThemeSync()` ji volá při změně volby. Při „Systém“ navíc poslouchá `matchMedia('(prefers-color-scheme: dark)')`, takže když se počítač večer sám přepne do tmavého režimu, aplikace ho následuje bez obnovení stránky.
3. **Žádné probliknutí** (`apps/web/index.html`): React se načte až po stažení JavaScriptu. Kdyby téma nastavoval jen React, uživatel tmavého tématu by při každém načtení na zlomek sekundy viděl bílou stránku. Proto malý inline skript v `<head>` přečte `localStorage` a nastaví `data-theme` ještě před prvním vykreslením. Je to jediné místo, kde se logika `resolveTheme` opakuje, a komentář na to upozorňuje. **Aktualizace (TS1):** skript je kvůli CSP bez `'unsafe-inline'` v samostatném souboru `apps/web/public/boot.js` (blokující `<script src>` v `<head>`) a shodu s `resolveTheme()` / `resolveLocale()` hlídá test `src/boot.test.js`.

### 2.3 Přepínač a přístupnost

`ThemeSwitcher` vypadá jako segmentový přepínač z vize (`.seg`), ale sémanticky je to **skupina přepínačů** (`RadioGroup` z React Aria): čtečka oznámí „Vzhled, skupina přepínačů, Tmavé, vybráno 3 ze 3“, šipky mění volbu a `Tab` skočí dál. Vybraný segment má jiné pozadí **i tučné písmo**, takže význam nenese jen barva.

Kam přepínač umístit? Vize odkládala obrazovku Nastavení („jediná volba navíc přijde s tmavým tématem“) a plán uvádí dialog D4. Ten byl ale dostupný jen klávesou `?` a z nabídky projektu, tedy ne na mobilu ani na úvodní obrazovce. Do navigace proto přibylo tlačítko **Vzhled a zkratky**, které D4 otevře odkudkoli.

Prohlížeč na mobilu dostává i `<meta name="theme-color">` s barvou pozadí aktuálního tématu, takže lišta prohlížeče má stejnou barvu jako aplikace.

## 3. N2 — export a import

### 3.1 Klíčové rozhodnutí: jedna cesta pro JSON i CSV

Dva formáty a dva směry by snadno vedly ke čtyřem samostatným implementacím. Místo toho má import mezikrok, **plán importu** (`ImportPlan`): čistý strom projektů, oddílů a úkolů bez id a bez pořadí.

```mermaid
flowchart LR
  J["záloha .json"] -->|planFromJson| P["ImportPlan<br/>strom bez id"]
  C["projekt .csv"] -->|planFromCsv| P
  P -->|materializePlan| CH["Changes<br/>nové dokumenty"]
  CH -->|"stejné writeChanges + ops<br/>jako běžné příkazy"| DB[("MongoDB")]
  P -->|summarizePlan| N["náhled v prohlížeči"]
```

Všechno nalevo od databáze je v `@onward/domain` (`packages/domain/src/transfer/`) jako čisté funkce. Má to tři výhody:

- **Náhled v prohlížeči i kontrola na serveru používají stejný kód.** Uživatel vidí „Naimportuje se 1 projekt, 2 oddíly a 4 úkoly“ a upozornění dřív, než cokoli uloží, a server dojde ke stejnému výsledku.
- **Invarianty se vynucují na jednom místě** (`materializePlan`): projekt bez oddílu dostane „Úkoly“ (I1) a hotový úkol dokončí i své otevřené potomky (I4).
- **Testy nepotřebují databázi.** 27 unit testů běží pod sekundu.

### 3.2 Proč import vždy zakládá nové projekty

`materializePlan` přidělí **nová id** (`crypto.randomUUID()`) a nové klíče pořadí. Import tak nikdy nepřepíše existující data, ani když stejnou zálohu naimportuješ dvakrát nebo do jiného účtu. Id ze souboru slouží jen k propojení dokumentů uvnitř souboru (oddíl → projekt, úkol → rodič). Importované projekty se zařadí za všechny stávající.

Funkce `materializePlan` dostane generátor id jako parametr (`newId`), aby zůstala čistá. Server jí předá `randomUUID`, testy předají počítadlo s předvídatelným výsledkem.

### 3.3 Import jde vrátit zadarmo

Server import zapíše stejným mechanismem jako každý příkaz (report MVP, kap. 5.3–5.5). Před-obraz importu jsou samé `doc: null` („tyto dokumenty vznikly“):

```js
// apps/api/src/db/transfer.js (zkráceno)
const empty = createState();                        // „předtím nic nebylo“
const before = beforeImage(empty, changes, ownerId); // → [{ c: 'tasks', _id, doc: null }, …]
await writeChanges(db, ownerId, changes, session, empty);   // samé insertOne
await bumpRevisions(db, ownerId, projectIds, session);
const opId = await recordOperation(db, session, { type: 'data.import', before, … });
```

Obecné `undoOperation` pak dokumenty s `doc: null` smaže, takže „Zpět“ po importu funguje bez jediného řádku nového kódu. Je to druhý doklad, že obecný před-obraz byl dobrá volba (architektura 3.1).

### 3.4 JSON záloha

`GET /api/export` vrátí soubor `onward-zaloha-RRRR-MM-DD.json`:

```json
{ "format": "onward-export", "version": 1, "exportedAt": "2026-12-04T10:00:00.000Z",
  "projects": [ … ], "sections": [ … ], "tasks": [ … ] }
```

- Dokumenty jsou v doménovém tvaru (bez `ownerId`), takže soubor přečte člověk i jiný nástroj.
- `format` a `version` umožní za rok poznat starou zálohu a převést ji.
- `planFromJson` je přísný na **vazby**: duplicitní id, oddíl bez projektu, úkol bez oddílu, rodič v jiném oddílu a cyklus (a → b → a) vedou na chybu `BROKEN_REFERENCE`. Na chybějící volitelná pole je benevolentní, protože ručně upravená záloha nemusí mít všechno.
- Cyklus se pozná jednoduše: strom se prochází od oddílů dolů. Úkol, ke kterému se tak nedá dojít, musí být v cyklu.

### 3.5 CSV a jiné aplikace

Pro výměnu s jinými aplikacemi jsme převzali formát **Todoistu**, protože ho zná řada nástrojů ([dokumentace formátu](https://www.todoist.com/help/articles/import-or-export-todoist-project-templates-YC8YvN)):

```csv
TYPE,CONTENT,DESCRIPTION,PRIORITY,INDENT,DATE,IS_COLLAPSED,DONE
section,Před cestou,,,,,FALSE,
task,Koupit letenky,Praha – Tokio,1,1,2026-12-20,,FALSE
task,Vybrat sedadlo,,4,2,,,FALSE
```

| Sloupec | Význam | Převod |
|---|---|---|
| `TYPE` | `section`, `task`, `note` (komentář → připojí se k poznámce úkolu nad ním) | |
| `CONTENT` | název | |
| `DESCRIPTION` | poznámka | |
| `PRIORITY` | Todoist: 1 = nejvyšší, 4 = žádná | 1 → vysoká, 2 → střední, 3 → nízká, 4 / prázdné → žádná |
| `INDENT` | 1 = nejvyšší úroveň, 2 = pod-úkol… | |
| `DATE` | termín | `RRRR-MM-DD`, `RRRR-MM-DDThh:mm…`, `D. M. RRRR` |
| `IS_COLLAPSED` | sbalený oddíl (i Todoist) | |
| `DONE` | rozšíření Onwardu, aby export → import nic neztratil | |

Import je záměrně tolerantní, protože soubory z cizích aplikací nebývají dokonalé:

| Situace | Co import udělá |
|---|---|
| oddělovač `;` (český Excel) nebo tabulátor | pozná ho z hlavičky |
| BOM, CRLF, uvozovky, víceřádkové buňky | RFC 4180 parser `parseCsv` |
| jiné názvy sloupců | aliasy česky i anglicky: `Název`, `Title`, `Termín`, `Due date`, `Hotovo`, `Completed`, `Oddíl`, `List`… |
| oddíl jako sloupec místo řádků `section` | oddíly se založí podle názvu |
| termín slovy („every day“), neznámá priorita | úkol se naimportuje bez termínu nebo priority, s upozorněním |
| `INDENT` přeskočí úroveň (1 → 3) | zařadí úkol o úroveň výš, s upozorněním |
| řádek bez názvu, neznámý `TYPE` | vynechá ho, s upozorněním |

**Upozornění a chyby nesou kódy, ne české věty** (`{code: 'DATE_IGNORED', line: 7, value: 'every day'}`). Text skládá frontend (`apps/web/src/errors.js`). Je to stejné pravidlo jako u chyb API z MVP a připravuje půdu pro angličtinu (N8).

> **Aktualizace (N8):** texty jsou od N8 v katalogu `apps/web/src/i18n/messages/common.js` (`import.warning.<CODE>`, `import.reason.<REASON>`), `errors.js` je jen vyhledá.

Export CSV začíná znakem BOM (`\uFEFF`). Bez něj by Excel soubor v UTF-8 otevřel jako Windows-1250 a rozbil diakritiku.

### 3.6 HTTP API

| Metoda a cesta | Tělo / odpověď |
|---|---|
| `GET /api/export` | JSON záloha jako příloha (`Content-Disposition: attachment`) |
| `GET /api/projects/:id/export.csv` | CSV projektu jako příloha, název souboru = název projektu |
| `POST /api/import` | `{format: 'json', data}` nebo `{format: 'csv', name, content}` → `{opId, projectIds, warnings}` |

- Chyba souboru: `400 IMPORT_INVALID` s důvodem v `issues[0].reason` (`NOT_ONWARD_EXPORT`, `INVALID_JSON`, `BROKEN_REFERENCE`, `NO_TITLE_COLUMN`, `EMPTY`, `TOO_LARGE`). Rozbor souboru proběhne před transakcí, takže při chybě se nic nezapíše.
- Limity: 10 MB, 200 projektů, 5 000 úkolů (hranice z rizika 5 architektury). Výchozí limit těla API zůstává 256 kB, vyšší limit platí jen pro trasu importu.
- Název souboru s diakritikou: hlavička nese `filename="…"` (ASCII záloha) i `filename*=UTF-8''…` (RFC 5987).

> **Aktualizace (N8, N11):** `POST /api/import` přijímá i `locale: 'cs' | 'en'` (názvy, které import doplní sám). Od N11 platí navíc nejvýš 2 000 oddílů v JSON a 20 000 řádků CSV, limity se kontrolují před sestavením plánu a import má limit 20 požadavků za hodinu na uživatele (429 `RATE_LIMITED`).

### 3.7 Frontend

- **Dialog D5 Import a export** (`features/transfer/TransferDialog.jsx`) otevře tlačítko v navigaci. Export stáhne soubor přes dočasný odkaz `<a download>`, stránka zůstane, protože server posílá `attachment`.
- **`prepareImport(file)`** (`features/transfer/prepare.js`) přečte soubor, podle přípony nebo obsahu rozhodne mezi JSON a CSV a spustí doménový parser. Výsledek je tělo požadavku a náhled. Chyby jsou stejné `DomainError` jako na serveru, takže je zobrazí stejná funkce `errorMessage`.
- **Po importu** se obnoví seznamy projektů, uloží se `lastOpId` (pro `Ctrl+Z`) a toast „Importováno: … · Zpět“. Když vznikl jediný projekt, rovnou se otevře.
- **Nabídka projektu** dostala položku **Exportovat do CSV**, a to i u archivovaného projektu.

## 4. Testy

| Úroveň | Soubor | Co hlídá |
|---|---|---|
| unit | `packages/domain/test/transfer.test.js` | CSV parser (uvozovky, `;`, BOM, víceřádkové buňky), priority a data, import Todoist CSV i obecné tabulky s českou hlavičkou, **CSV export → import vrátí stejný projekt**, **JSON záloha → import vrátí stejnou strukturu s novými id**, odmítnutí cizího JSON, rozbitých vazeb a cyklů, I1, I4, pořadí za stávajícími projekty, limity |
| integrační | `apps/api/test/transfer.test.js` | export jen vlastních dat (I8), JSON záloha → import → **Zpět odstraní kopie**, CSV kulatá cesta přes HTTP, upozornění v odpovědi, `400 IMPORT_INVALID` bez zápisu, soubor nad výchozím limitem 256 kB, 404 pro cizí CSV, 401 bez přihlášení |
| komponentové | `features/theme/theme.test.jsx`, `features/transfer/TransferDialog.test.jsx` | „Systém“ sleduje změnu systému za běhu, explicitní volba vyhraje a uloží se, radiogroup se ovládá šipkami; náhled importu ukáže počty a čitelná upozornění **bez odeslání na server**, chyba zablokuje tlačítko, import pošle upravený název, nastaví „Zpět“ a otevře projekt |
| E2E | `e2e/nice-to-haves.spec.js` | téma podle systému, volba přežije obnovení stránky, **axe bez porušení WCAG 2.2 AA v tmavém tématu** (D4, S1, S2), stažení zálohy → import → Zpět, import Todoist CSV (`e2e/fixtures/todoist-japonsko.csv`) → CSV export, chybový soubor |

Sdílené pomocné funkce E2E testů (`login`, `createProject`, `scanA11y`, `toast`) se přesunuly do `e2e/helpers.js`.

## 5. Drobné změny mimo N1 / N2

| Změna | Proč |
|---|---|
| limit pokusů o přihlášení jde nastavit proměnnou `LOGIN_RATE_LIMIT` (výchozí 10) | E2E testy se přihlašují 14× za pár sekund ze stejné IP a 11. pokus dostal 429. Playwright nastavuje 1000, produkce zůstává na 10. |
| `ApiError` nese `issues` z problem+json | frontend potřebuje důvod chyby importu |
| D4 se jmenuje „Vzhled a klávesové zkratky“ | obsahuje i přepínač tématu |
| nové ikony `sun`, `transfer`, `download` | navigace a tlačítko exportu |

## 6. Omezení a možná pokračování

- Tlačítko pro výběr souboru je nativní, jeho text („Vybrat soubor“ / „Choose File“) řídí jazyk prohlížeče.
- Slovní termíny z Todoistu („every day“, „tomorrow“) se neimportují, jen se ohlásí. Smysluplně je převede až parser rychlého zadání (N10).
  - **Aktualizace (N10):** parser rychlého zadání do importu CSV zapojený není; slovní termíny se dál jen ohlásí (`DATE_IGNORED`). „tomorrow“ by záviselo na dni exportu a „every day“ je opakování, které Onward nemá.
- CSV obsahuje jen data, která Onward zná. Štítky z Todoistu (`@label` v názvu) zůstanou v názvu jako text.
- Import nevkládá úkoly do **existujícího** projektu, vždy zakládá nový. Pro zálohy je to bezpečnější. Import do existujícího projektu by potřeboval jiný příkaz s kontrolou I5 (archiv).

## 7. Kudy do kódu

| Soubor | Obsah |
|---|---|
| `packages/domain/src/transfer/csv.js` | `parseCsv`, `toCsv`, detekce oddělovače |
| `packages/domain/src/transfer/plan.js` | `ImportPlan`, `materializePlan`, `summarizePlan`, limity, `importError` |
| `packages/domain/src/transfer/json.js` | `buildExport`, `planFromJson` |
| `packages/domain/src/transfer/csv-project.js` | `projectToCsv`, `planFromCsv`, aliasy sloupců, `parsePriority`, `parseDue` |
| `apps/api/src/db/transfer.js` | `exportAll`, `importPlan` (transakce + operace pro „Zpět“) |
| `apps/api/src/routes/transfer.js` | `/api/export`, `/api/projects/:id/export.csv`, `/api/import` |
| `apps/web/src/features/theme/` | `theme.js` (store, `resolveTheme`, `useThemeSync`), `ThemeSwitcher.jsx` |
| `apps/web/src/features/transfer/` | `prepare.js`, `TransferDialog.jsx` |
| `apps/web/index.html` | inline skript proti probliknutí tématu (**Aktualizace (TS1):** `apps/web/public/boot.js`) |
