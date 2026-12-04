# Onward — report z implementace N4 (pohledy „Dnes“ a „Nadcházející“) a N5 (vyhledávání)

Verze 1.0 · 4. 12. 2026 · navazuje na `ONWARD-NICE-TO-HAVES.md` (v1.2), `ONWARD-REPORT-IMPLEMENTACE-MVP.md` a `ONWARD-REPORT-N1-N2.md`

Stejný styl jako předchozí reporty: nejdřív „proč“, potom „jak“ na skutečném kódu.

## 1. Shrnutí

| Položka | Co uživatel dostal | Kde to najde |
|---|---|---|
| **N4** Dnes | otevřené úkoly všech úrovní **po termínu** a **s dnešním termínem** ze všech aktivních projektů, ve dvou skupinách. Počet je vidět v navigaci. | navigace → **Dnes**, adresa `/dnes` |
| **N4** Nadcházející | otevřené úkoly s termínem **od zítřka na 14 dní**, seskupené po dnech („Zítra · so 5. 12.“, „Po 7. 12.“) | navigace → **Nadcházející**, `/nadchazejici` |
| **N5** Hledat | hledání v **názvech a poznámkách** všech projektů včetně archivu. Nezáleží na velikosti písmen ani diakritice a stačí začátek slova („dlaz“ najde „dlažbu“). Shody jsou zvýrazněné, u poznámky se ukáže úryvek. | navigace → **Hledat**, klávesa `/`, `/hledat?q=…` |

V obou pohledech i ve výsledcích hledání jde úkol **dokončit přímo v seznamu**, včetně toastu „Zpět“ a `Ctrl+Z`. Klik na název otevře detail úkolu v jeho projektu. Každý řádek ukazuje, kam úkol patří: **Projekt › Oddíl › rodič**.

| Kontrola | Výsledek |
|---|---|
| Unit testy domény | 92/92 (12 nových) |
| Integrační testy API (skutečná MongoDB) | 55/55 (9 nových) |
| Komponentové testy FE | 59/59 (9 nových) |
| E2E v prohlížeči | 17/17 (3 nové, včetně axe WCAG 2.2 AA na všech třech obrazovkách) |
| ESLint, build | čisté |

## 2. Odchylka od plánu: vyhledávání bez textového indexu MongoDB

Seznam nice-to-haves navrhoval *„MongoDB text index nad `title` a `note`“*. Pro češtinu se nehodí ze dvou důvodů:

1. **Textový index nezná češtinu.** Stemming (převod slov na základní tvar) podporuje jen asi 15 jazyků, čeština mezi nimi není ([seznam jazyků](https://www.mongodb.com/docs/manual/reference/text-search-languages/)).
2. **Hledá jen celá slova.** Dotaz „dlažba“ by nenašel „dlažbu“ a „dlaž“ by nenašel nic. V češtině se slova skloňují, takže by hledání selhávalo na většině běžných dotazů.

**Zvolené řešení:** regulární výraz, který ignoruje diakritiku a velikost písmen. Hledá v úkolech jednoho vlastníka a používá k tomu existující index začínající `ownerId`. Pro osobní měřítko (stovky až tisíce úkolů) je to rychlé a hledání najde i část slova. Kdyby dat výrazně přibylo, další krok je předpočítané pole bez diakritiky s vlastním indexem nebo specializovaný vyhledávač. Odchylka je zapsaná i v seznamu `ONWARD-NICE-TO-HAVES.md` (úpravy verze 1.3).

## 3. N4 — pohledy napříč projekty

### 3.1 Čtecí model na serveru

Pohledy jsou **čtecí model** (read model, report MVP 5.6): server poskládá data pro konkrétní obrazovku jedním požadavkem. Příkazy a doména se nemění.

```js
// apps/api/src/read-models/views.js (zkráceno)
const active = await db.collection('projects').find({ ownerId, status: 'active' }).toArray();
const found = await db.collection('tasks').find({
  ownerId,
  done: false,
  due: after === null ? { $ne: null, $lte: until } : { $gt: after, $lte: until },
  projectId: { $in: active.map((p) => p._id) },     // archiv je jen pro čtení, do pohledů nepatří
}).limit(VIEW_LIMIT + 1).toArray();
```

- **Nový index `{ownerId, done, due}`** (z plánu) pokrývá přesně tento dotaz: vlastník, jen otevřené úkoly a rozsah termínů.
- **„Dnes“ určuje klient** (`?today=RRRR-MM-DD`). Server může běžet v jiném časovém pásmu než uživatel, stejně jako u karet projektů v MVP.
- **Termíny jsou řetězce `RRRR-MM-DD`**, takže `$lte: '2026-12-04'` funguje i na řetězcích, protože se řadí lexikograficky. Rozhodnutí z architektury (3.1) se tu vyplácí.
- `$ne: null` je nutné, protože v MongoDB platí `null < "2026-…"` a úkoly bez termínu by jinak vypadaly jako „po termínu“. Na stejnou past jsme narazili u karet projektů.
- Strop 500 úkolů na pohled. Server vrací `truncated: true` a UI zobrazí poznámku.

### 3.2 Kontext úkolu: kam patří

Úkol vytržený z projektu potřebuje vědět, kde leží. `withContext()` (`read-models/task-context.js`) doplní každému úkolu:

```json
{ "title": "Vyzvednout pas", "due": "2026-12-04", "hasNote": false,
  "context": { "projectName": "Cesta", "sectionName": "Úkoly", "parents": ["Připravit cestu"],
               "projectStatus": "active" },
  "progress": { "done": 1, "total": 2 } }
```

- **Předci** se načítají po úrovních nahoru: jeden dotaz na úroveň, dokud nějaký rodič chybí. Hloubka bývá 1–3.
- **`n/m`** spočítá jedna agregace přes přímé děti nalezených úkolů. Kvůli tomu přibyl index `{ownerId, parentId}`.
- **Poznámka se neposílá.** Může mít až 20 000 znaků a seznam potřebuje jen vědět, že existuje (`hasNote`).
- Řazení: podle termínu, při shodě podle pořadí projektu, oddílu a úkolu. Je tedy stejné jako v navigaci a v projektu.

### 3.3 API

| Metoda a cesta | Odpověď |
|---|---|
| `GET /api/views/today?today=` | `{today, tasks, truncated}`: termín ≤ dnes |
| `GET /api/views/upcoming?today=&days=14` | `{today, until, tasks, truncated}`: dnes < termín ≤ dnes + `days` (1–90) |
| `GET /api/search?q=` | `{terms, tasks, total}`: nejvýš 50 nejlepších z nejvýš 500 kandidátů, u poznámky `noteSnippet` (kap. 4). Od N11 limit 120 požadavků za minutu na uživatele. |

### 3.4 Frontend

- **`ViewTaskRow`** (`features/views/ViewTaskRow.jsx`) je řádek pro pohledy i hledání. Na rozdíl od S2 to není strom (`treeitem` s roving tabindexem), ale **obyčejný seznam**: checkbox a **odkaz** s názvem jsou přirozené zastávky klávesy Tab, Enter na odkazu otevře detail. Štítky (priorita, termín, `n/m`, poznámka) používají stejnou komponentu `TaskMeta` jako S2.
- **Skupiny** (`TaskGroup`) vypadají jako karty oddílů v S2: „Po termínu“ jantarově, „Dnes“ akcentovou barvou, vždy s textem. Význam tedy nikdy nenese jen barva.
- **Nadpis dne** `dayHeading()` skládá „Zítra · so 5. 12.“ z doménové funkce `longDate`. Rok se přidá, jen když se liší od letošního.
  - **Aktualizace (N8):** `dayHeading` i `longDate` jsou od N8 v `apps/web/src/i18n/dates.js` (podle jazyka); `ViewPages.jsx` je jen importuje.

### 3.5 Dokončení mimo projekt

Příkazy (`useCommand`) počítají optimistickou změnu doménovou funkcí nad **stavem projektu v cache**. V pohledu ale projekt načtený být nemusí. Řešení:

```js
// features/views/ViewTaskRow.jsx — useToggleDone()
await queryClient.fetchQuery(projectQueryOptions(task.projectId));   // načti projekt (nebo vezmi čerstvý z cache)
await run('task.complete', { id: task._id }, { message: completedMessage });
```

Dokončení tak běží **stejnou cestou jako v projektu**: invarianty (dokončení i pod-úkolů), toast „Dokončeno včetně 1 pod-úkolu · Zpět“ i `Ctrl+Z`. Řádek se přeškrtne hned (lokální stav `doneOverride`). Po potvrzení serveru se pohled načte znovu a dokončený úkol zmizí. Při chybě se zaškrtnutí vrátí a ukáže se toast ⚠.

### 3.6 Aktuálnost dat

Pohledy a hledání skládají data z mnoha projektů, takže je musí zneplatnit **každá** změna úkolu. Přibyla jedna sdílená funkce:

```js
// apps/web/src/api/keys.js
export function invalidateDerived(queryClient) {
  queryClient.invalidateQueries({ queryKey: keys.allProjects });  // karty, navigace
  queryClient.invalidateQueries({ queryKey: keys.views });        // Dnes, Nadcházející
  queryClient.invalidateQueries({ queryKey: keys.searchAll });    // výsledky hledání
}
```

(Od N6 zneplatňuje i koš, `keys.trash`.)

Volá ji úspěšný příkaz (`useCommand`), „Zpět“ (`undo.js`) i import (`TransferDialog`). Dřív tam byly tři kopie stejného volání pro seznamy projektů. `invalidateQueries` data jen označí jako zastaralá a znovu se načtou, až když je někdo zobrazuje, takže to nic nestojí.

Pohledy mají navíc `staleTime: 0`: při každém otevření stránky se načtou znovu. Projeví se tak i změny z jiného zařízení. E2E test na to narazil: data vložená přes API se v pohledu neukázala, protože navigace měla výsledek „Dnes“ v cache z doby před vložením.

## 4. N5 — vyhledávání

### 4.1 Sdílená doménová funkce

Vzor hledání žije v `@onward/domain` (`src/search.js`), protože ho potřebuje server (dotaz) i prohlížeč (zvýraznění shody). Kdyby každá strana měla vlastní pravidla, zvýrazněná část by se mohla lišit od toho, co server našel.

```js
termPattern('dlaz')
// → '[dďDĎ][lĺľłLĹĽŁ][aáäàâăąåAÁÄÀÂĂĄÅ][zžźżZŽŹŻ]'
```

- Každé písmeno se nahradí **třídou znaků** se všemi variantami s diakritikou.
- **Velká písmena jsou v třídě výslovně.** Příznak `i` (ignoruj velikost) v MongoDB (knihovna PCRE) nemusí sjednotit velikost u znaků mimo ASCII, tedy právě u `Ž` a `ž`.
- Speciální znaky regulárních výrazů se escapují: dotaz `c++ (kurz` hledá doslova tento text a `.*` nenajde všechno.
- `searchTerms()` zkrátí dotaz na 100 znaků a rozdělí ho na nejvýš 5 slov (od N11 se řídicí znaky mění na mezeru). **Každé slovo musí být v názvu nebo v poznámce** (AND mezi slovy, OR mezi poli).

### 4.2 Relevance

MongoDB u regulárního výrazu relevanci nepočítá, proto server seřadí kandidáty (nejvýš 500) sám:

| Kritérium | Váha |
|---|---|
| každé slovo nalezené v **názvu** | +4 |
| úkol je **otevřený** | +2 |
| projekt je **aktivní** (ne v archivu) | +1 |
| při shodě | pořadí projektu, oddílu, úkolu |

Vrací se 50 nejlepších a celkový počet: „Zobrazeno 50 nejlepších z 120 úkolů“. U shody v poznámce server pošle jen **úryvek** kolem první shody (`snippet`), ne celou poznámku.

### 4.3 Obrazovka hledání

- **Dotaz je v URL** (`/hledat?q=dlaz`). Tlačítko Zpět z detailu úkolu vrátí stejné výsledky a odkaz na hledání jde poslat dál.
- **Debounce 200 ms:** požadavek odejde až po krátké pauze v psaní, ne po každém písmenu. Jedno písmeno se nehledá vůbec, protože by vrátilo skoro všechno.
- `placeholderData: keepPreviousData`: během psaní zůstanou vidět předchozí výsledky, nic neproblikne.
- **Klávesnice:** `/` odkudkoli otevře hledání (na stránce hledání vrátí fokus do pole), `Enter` v poli otevře první výsledek. Zkratka `/` patří mezi jednoklávesové a jde vypnout v D4. Je uvedená i v tabulce zkratek.
- **Čtečky obrazovky:** souhrn „Nalezeny 3 úkoly“ je v `role=status`, takže se přečte při každé změně výsledků. Zvýraznění (`<mark>`) má akcentové pozadí i tučné písmo, takže nenese význam jen barvou.

## 5. Testy

| Úroveň | Soubor | Co hlídá |
|---|---|---|
| unit | `packages/domain/test/search.test.js` | diakritika a velikost písmen oběma směry („DLAŽ“ ↔ „dlazdice“), začátek slova (skloňování), doslovné speciální znaky, úryvek s výpustkou, zvýraznění skládající se zpět na původní text |
| integrační | `apps/api/test/views.test.js` | Dnes = po termínu + dnes, všechny úrovně, bez hotových, bez úkolů bez termínu, **bez archivu**; kontext a `n/m`, poznámka se neposílá; okno Nadcházející a parametr `days`; izolace vlastníků (I8); hledání: pořadí podle relevance, AND mezi slovy, úryvek, speciální znaky, prázdný dotaz, izolace |
| komponentové | `apps/web/src/features/views/views.test.jsx` | nadpisy dnů a české tvary; řádek ukáže cestu, štítky a odkaz; **dokončení načte projekt, spustí doménový příkaz a nabídne Zpět**; při chybě serveru se zaškrtnutí vrátí; archiv je jen pro čtení; hledání počká na pauzu, zapíše dotaz do URL, zvýrazní shody, jedno písmeno nehledá, Enter otevře výsledek |
| E2E | `e2e/views-search.spec.js` | data přes API, Dnes se skupinami a cestou, dokončení z pohledu a Zpět, Nadcházející po dnech a odkaz do detailu, `/` → hledání bez diakritiky v názvu i poznámce, Enter → detail → Zpět vrátí dotaz; axe na všech třech obrazovkách |

## 6. Drobné změny mimo N4 / N5

| Změna | Proč |
|---|---|
| `completedMessage()` ve `format.js` | text toastu po dokončení teď sdílí projekt (S2) i pohledy |
| `invalidateDerived()` v `api/keys.js` | jedno místo pro zneplatnění odvozených dat místo tří kopií |
| ikona `upcoming` | navigace „Nadcházející“ |

## 7. Omezení a možná pokračování

- **Pohledy neukazují úkoly z archivu** (archiv je jen pro čtení). Hledání archiv prochází a výsledky z něj označí „v archivu“, checkbox je tam neaktivní.
- **Délka „Nadcházejících“ je pevně 14 dní.** API už umí 1–90 dní, přepínač v UI zatím není.
- **Úkoly bez termínu** v pohledech nejsou, záměrně. Pohled „Doručené / bez termínu“ by byl další čtecí model nad stejným indexem.
- **Hledání neprochází názvy projektů a oddílů.** Ty najde dialog „Přesunout do…“ (D3), který hledání v oddílech už má.
- **Měřítko:** regulární výraz bez prefixového indexu prochází všechny úkoly vlastníka. Při tisících úkolů je odezva v milisekundách, při stovkách tisíc by se vyplatilo předpočítané pole (viz kap. 2).

## 8. Kudy do kódu

| Soubor | Obsah |
|---|---|
| `packages/domain/src/search.js` | `searchTerms`, `termPattern`, `snippet`, `highlight` |
| `apps/api/src/read-models/task-context.js` | `withContext` (projekt, oddíl, předci, `n/m`), `compareByPlace` |
| `apps/api/src/read-models/views.js` | `dueTasks` (N4), `searchTasks` (N5, relevance) |
| `apps/api/src/routes/views.js` | `/api/views/today`, `/api/views/upcoming`, `/api/search` |
| `apps/api/src/db/mongo.js` | nové indexy `{ownerId, done, due}` a `{ownerId, parentId}` |
| `apps/web/src/features/views/ViewTaskRow.jsx` | řádek a skupina, dokončení mimo projekt, zvýraznění |
| `apps/web/src/features/views/ViewPages.jsx` | `TodayPage`, `UpcomingPage`, `dayHeading`, `groupByDue` |
| `apps/web/src/features/views/SearchPage.jsx` | hledání, debounce, dotaz v URL |
| `apps/web/src/api/queries.js` | `useView`, `useSearch` |
