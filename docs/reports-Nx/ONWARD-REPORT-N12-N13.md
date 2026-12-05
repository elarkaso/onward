# Onward — report z implementace N12 (CI) a N13 (zanoření tažením)

Verze 1.0 · 4. 12. 2026 · navazuje na `ONWARD-NICE-TO-HAVES.md` (v1.6) a předchozí reporty (`…-MVP`, `…-N1-N2`, `…-N4-N5`, `…-N6-N7`, `…-N8-N9`, `…-N10-N11`)

Stejný styl jako dříve: nejdřív „proč“, potom „jak“ na skutečném kódu. Tímto párem je seznam nice-to-haves prázdný. Kapitola 4 shrnuje kontrolu reportů N1–N13 a co se podle ní opravilo.

## 1. Shrnutí

| Položka | Co projekt / uživatel dostal |
|---|---|
| **N12** CI | GitHub Actions (`.github/workflows/ci.yml`) při každém push do `main` a pull requestu spustí lint, kontrolu formátu, build, testy všech tří balíčků, E2E v prohlížeči a build obou Docker image. Z `main` se image publikují do GHCR. |
| **N13** Zanoření tažením | Při tažení úkolu rozhoduje i vodorovný posun: doprava = pod-úkol řádku nad místem upuštění, doleva = o úroveň výš. Čára upuštění ukazuje, v jaké hloubce úkol skončí. Funguje i tažení na místě (chytit a posunout jen do strany). |

| Kontrola | Výsledek |
|---|---|
| Unit testy domény | 239/239 (`dropTarget` nahradily 4 testy `projectDrop`: +3; vyřazení anglických zkratek dnů z rychlého zadání: −7 případů) |
| Integrační testy API (skutečná MongoDB) | 78/78 (nová kontrola titulku 403) |
| Komponentové testy FE | 118/118 (3 nové) |
| E2E v prohlížeči | 27/27 (1 nový; tažení myší 3× po sobě stabilně) |
| ESLint, `prettier --check .`, build | čisté |
| actionlint (statická kontrola workflow) | bez nálezů |

## 2. N12 — CI

### 2.1 Joby

```mermaid
flowchart LR
  checks["checks<br/>tokeny, lint, prettier, build"] --> images
  test["test (matice)<br/>domain · api · web"] --> images
  e2e["e2e<br/>MongoDB + Playwright"] --> images
  images["images (matice)<br/>api · web → GHCR"]
```

| Job | Co dělá | Poznámka |
|---|---|---|
| `checks` | `npm ci`, `npm run tokens` + `git diff --exit-code` na `tokens.css`, `npm run lint`, `npx prettier --check .`, `npm run build -w apps/web` | `tokens.css` je v repozitáři; job hlídá, že odpovídá `tokens/*.json` |
| `test` | `npm test -w <balíček>` pro `packages/domain`, `apps/api`, `apps/web` paralelně (`fail-fast: false`) | API spouští skutečnou MongoDB přes Testcontainers; Docker na runneru je |
| `e2e` | `npm run session-key`, `npm run db:up -- --wait` (MongoDB jako replica set, healthcheck ho založí), Chromium, `npx playwright test` | všechny tři projekty (desktop, mobile = Pixel 7, pwa) běží v Chromiu. Při selhání se nahraje HTML report a trace jako artefakt a vypíšou se logy MongoDB. |
| `images` | Buildx + `docker/build-push-action`, cache v GitHub Actions | běží až po zelených `checks`, `test` a `e2e`. Na PR se image jen sestaví, z `main` se publikují `ghcr.io/<repo>/api` a `/web` s tagem commitu a `latest`. |

- **Oprávnění:** nahoře jen `contents: read`. `packages: write` má jen job `images`, který jediný publikuje.
- **`concurrency`:** nový push do stejné větve zruší rozběhnutý starý běh.
- **Node 26** jako na vývojovém stroji (`engines` v `package.json` je `>=24`, Dockerfile používají `node:24-alpine`).
- **Playwright v CI** (`process.env.CI`): HTML report pro artefakt a `forbidOnly`, aby zapomenutý `test.only` neprošel. Opakování neúspěšných testů (`retries`) záměrně není, aby se nestabilní test neschoval.

### 2.2 Co se kvůli CI opravilo v repozitáři

`npx prettier --check .` na čistém repozitáři neprošel, protože 8 souborů nikdy nebylo formátovaných: `index.html`, `compose.dev.yaml`, `tokens/*.json` a `package.json`. Opravy:
- Soubory jsem naformátoval. U `tokens/*.json` se změnil jen zápis polí; vygenerovaný `tokens.css` zůstal stejný, což job `checks` ověřuje.
- `package.json` je nově v `.prettierignore`, protože jeho formát určuje npm a při každé instalaci ho přepíše po svém.

### 2.3 Ověření

- **actionlint** (v Dockeru) workflow prošel bez nálezů.
- **Kroky joby `checks`** prošly lokálně.
- **Start MongoDB pro E2E:** compose s `--wait` dojde do stavu „healthy“. Klient z hostitele se přes `directConnection=true` připojí k primárnímu uzlu.

Na GitHubu workflow zatím neběžel, protože repozitář nemá vzdálený `origin`. První běh po pushi je proto první skutečné ověření.

## 3. N13 — zanoření tažením

### 3.1 Projekce hloubky

Seznam úkolů se vykresluje jako **plochý seznam řádků s hloubkou**, i když data jsou strom. Úkol se při tažení vkládá do mezery mezi dva řádky. Vodorovný posun určuje požadovanou hloubku:

```text
požadovaná hloubka = hloubka taženého řádku + round(posun X / šířka úrovně 28 px)
```

Ne každá hloubka dává strom, proto se omezí:

| Mez | Proč |
|---|---|
| nejvýš **hloubka řádku nad mezerou + 1** | úkol se může stát nejvýš prvním dítětem řádku nad sebou |
| nejméně **hloubka řádku pod mezerou** | jinak by se řádek pod mezerou „odtrhl“ od svého rodiče |

```js
// packages/domain/src/moves.js
export function projectDrop(state, { taskId, sectionId, rows, index, depth }) {
  const prev = rows[index - 1] ?? null;
  const next = rows[index] ?? null;
  const max = prev ? prev.depth + 1 : 0;
  const min = next ? Math.min(next.depth, max) : 0;
  const projected = Math.max(min, Math.min(Math.round(depth), max));
  // projected = prev.depth + 1 → první dítě `prev`
  // jinak → hned za předka `prev` v hloubce `projected` (za celý jeho podstrom)
  …
}
```

Výsledek je vstup příkazu `task.move` (`{id, sectionId, parentId, afterId}`), nebo `null`, když se nic nezmění. Server tak dostane stejný příkaz jako při `Ctrl+]`. Invarianty (I2–I4) i „Zpět“ se proto chovají stejně.

`projectDrop` je čistá funkce v doméně, protože jde o pravidlo stromu, ne o dnd-kit. Nahradila dřívější `dropTarget`, který úkol vždy udělal sourozencem řádku, nad kterým se pustil.

### 3.2 Napojení na dnd-kit

- `dropFor` (`features/project/dnd.jsx`) převede řádek pod ukazatelem a polovinu řádku (`before` / `after`) na mezeru v řádcích oddílu (`rowsBySection` z `ProjectPage`). Tažený úkol a jeho podstrom ze seznamu vynechá.
- **Tažení na místě:** vlastní řádek a podstrom taženého úkolu dřív nebyly cílem, takže ukazatel nad nimi „propadl“ na konec oddílu. Teď cílem jsou a znamenají „původní místo“. Chytit úkol a posunout ho jen doprava ho tedy zanoří pod řádek nad ním.
- **Indikátor:** čára upuštění začíná v cílové hloubce (`--drop-lvl`), takže je předem vidět, kam úkol padne.
- **Rozbalení rodiče:** nový rodič se po upuštění rozbalí, aby přesunutý úkol zůstal vidět (stejně jako u `Ctrl+]`).
- **Mobil:** seznam ukazuje jen nejvyšší úroveň, takže vodorovný posun hloubku nemění (`indentable={!mobile}`). Na telefonu zanořuje menu řádku (dlouhý stisk → Zanořit / Vynořit).

### 3.3 Změna chování oproti MVP

Puštění na spodní polovinu **rozbaleného** rodiče dřív dalo úkol za celý jeho podstrom jako sourozence. Teď z něj udělá **první dítě**, protože mezera je vizuálně mezi rodičem a jeho prvním dítětem. Odpovídá to tomu, co uživatel vidí, a stejně se chovají jiné stromové seznamy (Todoist, Notion).

### 3.4 Přístupnost

Tažení má od MVP rovnocennou alternativu z klávesnice (WCAG 2.5.7): `Ctrl+]` / `Ctrl+[` zanoří / vynoří, `Alt+↑/↓` posune a „Přesunout do…“ přesune do jiného oddílu. Instrukce pro čtečku u úchytu nově zmiňuje i vodorovný posun a obě zkratky.

## 4. Kontrola reportů N1–N13

Po implementaci prošel reporty (MVP, N1–N2 … N10–N11) audit: každé tvrzení proti kódu, testům, konfiguraci a historii commitů. Report N12–N13 jsem kontroloval sám stejným postupem. Historické reporty se nepřepisují. Kde popisují stav, který pozdější položka změnila, dostaly poznámku **„Aktualizace (Nx): …“**. Skutečné chyby jsou opravené přímo.

### 4.1 Chyby v dokumentech (opraveno přímo)

| Dokument | Chyba | Oprava |
|---|---|---|
| report MVP, ř. 3 | odkaz na neexistující `ONWARD-IMPLEMENTACNI-PLAN.md` | `ONWARD-IMPLEMENTACNI-PLAN-MVP.md` |
| plán MVP, kap. 4 | odkaz na neexistující `ONWARD-REPORT-IMPLEMENTACE.md` | `ONWARD-REPORT-IMPLEMENTACE-MVP.md` |
| plán MVP × seznam | **číslování nice-to-haves se liší**: plán N1–N12, seznam a všechny reporty i komentáře v kódu N1, N2, N4–N13 (N3 chybí od verze 1.1). Stejné číslo znamenalo jinou položku (plán N4 = Vyhledávání, seznam N4 = Pohledy). | převodní tabulka v plánu, vysvětlení v seznamu |
| N4–N5 | „5 slov po 100 znacích“: 100 znaků platí pro celý dotaz | opraveno; ukázka `termPattern` i s `DĎ` |
| N8–N9 | „31 nových“ testů FE: přibylo 32, jeden zmizel | opraveno |
| N10–N11 | „136 tabulkových případů“: ve skutečnosti 138 testů parseru, z toho 126 tabulkových | opraveno |
| N10–N11 | „dvoupísmenné zkratky ne“, ale parser bral anglické `sun`, `sat`, `wed`… („Lie in the sun“ dostalo termín v neděli) | **opraven kód** (4.3) i text |
| N10–N11 | `REGISTER_RATE_LIMIT` „v `compose.yaml` a `.env.example`“, ale nebyl tam | **doplněna konfigurace** (4.3) |
| N6–N7 | proč service worker neukládá `/api`: popsán jiný mechanismus (`navigateFallbackDenylist`) | správně: precache jen souborů aplikace, bez `runtimeCaching` |
| drobnosti | text toastu aktualizace, „příští pátek“ (= nejbližší pátek), `quickParse={false}` (prop se nepředává), „Stáhnout zálohu“ (otevře dialog), `npx @fastify/secure-session` (je `npm run session-key`) | opraveno |

### 4.2 Zastaralá tvrzení (poznámka „Aktualizace“)

| Dokument | Původně | Změnila to položka |
|---|---|---|
| MVP | `dates.js` v doméně vrací texty termínů | N8 (`dueKind` + `i18n/dates.js`) |
| MVP, ARCHITEKTURA | TTL operací 24 h na `ops.at` | N6 (`expiresAt`, smazání 30 dní) |
| MVP | session nejde odvolat, jediný limit IP + e-mail | N11 (`sessionVersion`, limit na IP, `TRUST_PROXY`) |
| MVP, N1–N2 | texty chyb a varování v `errors.js` | N8 (katalog) |
| MVP, kap. 9 | aplikační model bez tras, endpointů a indexů z N2–N11 | výčet doplněn |
| MVP | fáze 4 „neimplementované“ | vše hotové |
| N1–N2 | import: limity 10 MB / 200 / 5 000; „slovní termíny převede parser N10“ | N8 (`locale`), N11 (další limity, 20/h); parser do importu zapojený není |
| N4–N5 | `dayHeading` z doménového `longDate`; `invalidateDerived` bez koše; tabulka API bez `/api/search` | N8, N6; řádek doplněn |
| ARCHITEKTURA | offline jen „dokud je stránka otevřená“ | N7 (IndexedDB) |

### 4.3 Opravy v kódu a konfiguraci z kontroly

| Nález | Oprava |
|---|---|
| Rychlé zadání bralo anglické zkratky dnů, které jsou i běžnými slovy (`sun`, `sat`, `wed`) | dny v týdnu jen celými slovy v obou jazycích; test „Lie in the sun“ |
| Odpovědi 403 (`REGISTRATION_CLOSED`, `INVALID_CODE`, `WRONG_PASSWORD`) nesly v problem+json `"title": "Error"` | `TITLES` doplněn o 403 `Forbidden` |
| Hláška `TOO_LARGE` uváděla jen 200 projektů a 5 000 úkolů, i když import od N11 padá i na oddílech a řádcích | „nejvýš 200 projektů, 2 000 oddílů, 5 000 úkolů a 20 000 řádků CSV“ (cs i en) |
| `compose.yaml` nepředával `LOGIN_RATE_LIMIT` ani `REGISTER_RATE_LIMIT`; `.env.example` nepopisoval půlku proměnných z `config.js` | compose je předává z `.env`; `.env.example` popisuje všechny (`HOST`, `LOG_LEVEL`, `SESSION_KEY`, `COOKIE_SECURE`, limity…) |
| Registrace je po aktualizaci výchozí `open` i na existující instanci | výslovné upozornění v reportu N10–N11 a v ARCHITEKTURA (výchozí hodnotu jsem neměnil, viz 6) |

## 5. Testy

| Úroveň | Soubor | Co hlídá |
|---|---|---|
| unit (doména) | `tree-moves-dates.test.js` → `projectDrop` | sourozenec / dítě / vnouče podle posunu; omezení shora i zdola (mezi rodičem a jeho dítětem jen jako první dítě); začátek seznamu = nejvyšší úroveň i z jiného oddílu; vynoření doleva za bývalého rodiče; „nic se nemění“ = `null` |
| komponentové | `features/project/dnd.test.js` | `dropFor`: vlastní řádek (bez posunu nic, doleva vynoří), podstrom taženého úkolu = původní místo, oddíl = konec oddílu |
| E2E | `e2e/drag-indent.spec.js` | skutečná myš: Beta na místě doprava → dítě Alfy (a čára posunutá o 28 px), Gama nahoru a doprava → vnouče, Beta s podstromem doleva → zpět nahoru; axe po tažení |

Axe během tažení hlásí nízký kontrast u taženého řádku. Ten je záměrně průhledný (`opacity: 0.4`), protože skutečný řádek nese náhled pod kurzorem. Neaktivní zástupný prvek pravidlu kontrastu nepodléhá, proto test kontroluje stránku až po puštění.

## 6. Omezení

- **Hloubka nad 3:** vizuální odsazení končí na 3. úrovni (MVP), takže hlubší úrovně tažením nejdou rozlišit podle pixelů. Hlubší zanoření jde dál přes `Ctrl+]`.
- **Skupina „Dokončené“:** projekce funguje i v ní (dokončené pod-úkoly), ale dokončené úkoly nejvyšší úrovně táhnout nejde (MVP).
- **Registrace je ve výchozím stavu otevřená** (N11). Na veřejně dostupném serveru s jedním uživatelem doporučuji `REGISTRATION=closed`. **Aktualizace (TS4):** výchozí je nově `closed`.
- **CI:** zatím neběželo na GitHubu (viz 2.3). Image se publikují pod jménem repozitáře, nasazení ze GHCR (`compose.yaml` s `image:` místo `build:`) zůstává ruční volbou.

## 7. Kudy do kódu

| Soubor | Obsah |
|---|---|
| `.github/workflows/ci.yml` | CI |
| `playwright.config.js` | reporter a `forbidOnly` v CI |
| `.prettierignore` | `package.json` |
| `apps/api/src/http/errors.js`, `packages/domain/src/quick-add.js`, `compose.yaml`, `.env.example` | opravy z kontroly reportů (kap. 4.3) |
| `packages/domain/src/moves.js` | `projectDrop` |
| `apps/web/src/features/project/dnd.jsx` | `dropFor`, projekce při `onDragMove` / `onDragEnd`, indikátor hloubky |
| `apps/web/src/features/project/TaskRow.jsx`, `TaskRow.module.css` | `--drop-lvl` a odsazená čára |
