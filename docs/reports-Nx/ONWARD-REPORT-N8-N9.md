# Onward — report z implementace N8 (angličtina) a N9 (řazení, skrytí dokončených)

Verze 1.0 · 4. 12. 2026 · navazuje na `ONWARD-NICE-TO-HAVES.md` (v1.4) a předchozí reporty (`…-MVP`, `…-N1-N2`, `…-N4-N5`, `…-N6-N7`)

Stejný styl jako dříve: nejdřív „proč“, potom „jak“ na skutečném kódu. N8 se dotkla skoro každého souboru frontendu, ale principem je jednoduchá. N9 je malá změna nad stromem z domény.

## 1. Shrnutí

| Položka | Co uživatel dostal |
|---|---|
| **N8** Angličtina | Celé rozhraní česky i anglicky. Volba je v **Vzhled a zkratky → Jazyk / Language**: Podle systému / Čeština / English. Data, názvy dnů a měsíců i množná čísla jsou podle jazyka („3 úkoly“ / „3 tasks“, „Po 7. 12.“ / „Mon Dec 7“). Nový projekt dostane oddíl „Úkoly“, nebo „Tasks“. |
| **N9** Řazení | V hlavičce projektu je tlačítko **Zobrazení**: řadit ručně, podle termínu, nebo podle priority. Volba platí pro každý projekt zvlášť a pamatuje si ji zařízení. |
| **N9** Skrýt dokončené | Ve stejném menu: dokončené úkoly a pod-úkoly zmizí. Oddíl napíše, kolik jich skrývá („2 dokončené úkoly jsou skryté“). |

| Kontrola | Výsledek |
|---|---|
| Unit testy domény | 103/103 (testy textů termínů přešly na frontend, přibyly testy `dueKind` a `sortTasks`) |
| Integrační testy API (skutečná MongoDB) | 66/66 (2 nové) |
| Komponentové testy FE | 100/100 (32 nových; 1 test českých tvarů v `DeleteDialog.test.jsx` nahradily testy katalogu) |
| E2E v prohlížeči | 23/23 (2 nové) |
| ESLint, Prettier, build | čisté |

## 2. N8 — angličtina

### 2.1 Proč bez knihovny

Běžná volba je `react-i18next` nebo `react-intl`. Onward z nich potřebuje jen tři věci: vyhledat text podle klíče, dosadit parametr a vybrat tvar množného čísla. Všechny tři zvládne prohlížeč sám a vešly se do 90 řádků (`apps/web/src/i18n/index.js`):

```js
const pluralRules = { cs: new Intl.PluralRules('cs'), en: new Intl.PluralRules('en') };

export function translate(locale, key, params = {}) {
  let message = messages[locale]?.[key] ?? messages.cs[key];   // chybí anglicky → česky
  if (message === undefined) return key;                       // chybí úplně → klíč je vidět hned
  if (typeof message === 'object') {                           // množné číslo
    message = message[pluralRules[locale].select(Number(params.count ?? 0))] ?? message.other;
  }
  return message.replace(/\{(\w+)\}/g, (m, name) => params[name] ?? m);
}
```

**Množné číslo** řeší `Intl.PluralRules`, které zná pravidla každého jazyka. Čeština má pro celá čísla tvary `one` (1), `few` (2–4) a `other` (0, 5+), angličtina jen `one` a `other`:

```js
'count.tasks': { one: '{count} úkol', few: '{count} úkoly', other: '{count} úkolů' },   // cs
'count.tasks': { one: '{count} task', other: '{count} tasks' },                         // en
```

Dřívější české pomocné funkce (`ukolu(n)`, `oddilu(n)`, `plural(n, 'úkol', 'úkoly', 'úkolů')`) proto zmizely. Nahradilo je `count('tasks', n)`.

### 2.2 Katalogy

Texty jsou v `apps/web/src/i18n/messages/` po oblastech (`app.js`, `project.js`, `trash.js`…, celkem 16 souborů a 353 klíčů). Každý soubor má tvar `{ cs: {…}, en: {…} }`. `messages/index.js` je sloučí sám přes `import.meta.glob`, takže nová oblast znamená jen nový soubor. Sdílené texty (počty, termíny, priority, chyby podle `code`, varování importu, validace) jsou v `common.js`.

**Test katalogů** (`i18n/i18n.test.js`) hlídá, že:
- obě řeči mají stejné klíče,
- překlad používá stejné parametry (`{name}`) jako originál,
- plurály mají všechny tvary.

Zapomenutý překlad tak neprojde testy.

### 2.3 Jak komponenta pozná změnu jazyka

```jsx
const t = useT();                     // odebírá volbu jazyka → po změně se překreslí
return <h1>{t('trash.title')}</h1>;
```

Mimo komponenty (toasty z datové vrstvy, `errorMessage`, `completedMessage`) se volá obyčejné `t()`, které přečte aktuální volbu ze store. Platí jedno pravidlo: **komponenta, která zobrazuje přeložený text, volá `useT()`**, i když text skládá pomocná funkce. Jinak by se po přepnutí jazyka nepřekreslila.

Volba se ukládá v `localStorage` (`onward.locale`) jako motiv (N1):
- „Podle systému“ = čeština pro prohlížeč s češtinou v `navigator.languages`, jinak angličtina.
- `<html lang>` nastaví ještě před načtením Reactu skript v `index.html` (**Aktualizace (TS1):** `public/boot.js`), takže čtečka obrazovky čte správným hlasem od první vteřiny. Potom ho drží `useLocaleSync()`.
- Přepínač má popisek „Jazyk / Language“ a názvy jazyků jsou vždy ve vlastním jazyce. Kdo omylem přepne na jazyk, kterému nerozumí, najde cestu zpět.

### 2.4 Data: texty se přestěhovaly z domény do frontendu

Doména (`@onward/domain`) dosud vracela hotové české popisky („Po termínu · 12. 11.“). Doména ale má být bez rozhraní a zároveň jí rozumí server. Proto teď vrací jen **druh termínu** (`dueKind(due, today)` → `overdue | today | tomorrow | week | later`) a text skládá frontend (`i18n/dates.js`) přes `Intl.DateTimeFormat`:

| Funkce | čeština | angličtina |
|---|---|---|
| `dueLabel` | Po termínu · 1. 12. / Dnes / Po 7. 12. | Overdue · Dec 1 / Today / Mon Dec 7 |
| `longDate` (detail) | po 16. 11. 2026 | Mon, Nov 16, 2026 |
| `dayHeading` (Nadcházející) | Zítra · so 5. 12. | Tomorrow · Sat Dec 5 |

Termín je datum bez času, proto se formátuje v **UTC**. Jinak by v pásmu západně od Greenwiche „5. 12.“ ukázalo 4. 12. České výstupy jsou znak po znaku stejné jako dřív a hlídají to testy i E2E.

### 2.5 Co zůstává v jazyce, ve kterém vzniklo

Názvy projektů, oddílů a úkoly jsou data uživatele a nepřekládají se. Platí to i pro **názvy, které vytváří aplikace sama**: výchozí oddíl nového projektu, „Bez názvu“ a „Import“ při importu. Klient je proto posílá v jazyce uživatele:

- `project.create` má nový nepovinný vstup `sectionName` (bez něj „Úkoly“ jako dřív).
- `POST /api/import` přijímá `locale: 'cs' | 'en'` a doména vybere názvy z `DEFAULT_NAMES[locale]`.

Oddíl „Tasks“ tak po přepnutí do češtiny zůstane „Tasks“, stejně jako by ho uživatel sám přejmenoval.

### 2.6 Chyby

Server posílá chyby jako `code` od MVP. Proto stačilo přesunout tabulku textů z `errors.js` do katalogu (`error.<CODE>`, `import.reason.<REASON>`, `import.warning.<CODE>`). API se kvůli tomu nezměnilo.

## 3. N9 — řazení a „Skrýt dokončené“

### 3.1 Doména: porovnání sourozenců

```js
// packages/domain/src/tree.js
export function compareTasksBy(sort) {
  if (sort === 'due') return (a, b) => compareDue(a, b) || comparePriority(a, b) || compareRank(a, b);
  if (sort === 'priority') return (a, b) => comparePriority(a, b) || compareDue(a, b) || compareRank(a, b);
  return compareRank;
}
```

- **Podle termínu**: nejbližší nahoře, bez termínu na konci, při shodě vyšší priorita.
- **Podle priority**: vysoká → střední → nízká → žádná, při shodě bližší termín.
- Při úplné shodě vždy rozhodne **ruční pořadí** (`rank`), takže pořadí je stabilní a mezi obnoveními stránky neposkakuje.

Řadí se sourozenci na každé úrovni zvlášť a strom zůstává stromem. Pod-úkol se nikdy neodtrhne od rodiče.

### 3.2 Frontend

| Soubor | Co dělá |
|---|---|
| `features/project/viewPrefs.js` | zustand + `localStorage` (`onward.projectView`): `{ [projectId]: { sort, hideDone } }` |
| `features/project/ViewOptionsMenu.jsx` | menu React Aria se dvěma sekcemi: „Řadit“ (jedna volba) a „Zobrazit“ (zaškrtávací). Vybraná položka má fajfku, ne jen barvu. |
| `features/project/model.js` | `sectionRows(…, { sort, hideDone })` řadí a filtruje řádky. Vrací i `hiddenDoneCount`. |

**Proč v zařízení a ne na serveru:** jde o pohled, ne o data, stejně jako motiv nebo rozbalené úkoly. Na serveru by se kvůli tomu měnil model projektu i API, a druhé zařízení (telefon) může chtít jiné zobrazení.

**Stav je vidět bez otevření menu:** tlačítko na počítači ukazuje text („Podle termínu · Skrýt dokončené“). Na telefonu, kde je jen ikona, se objeví tečka, tedy tvar, ne jen barva. Přístupné jméno tlačítka nese celý stav: „Zobrazení projektu: Podle termínu, Skrýt dokončené“.

### 3.3 Ruční pořadí při řazení

Při řazení podle termínu nebo priority nemá ruční pořadí viditelný význam. Proto je vypnuté všechno, co s ním pracuje:

| Akce | Při řazení podle termínu / priority |
|---|---|
| tažení úkolu | vypnuté, úchyt se nezobrazí |
| Alt+↑/↓ | toast „Pořadí jde měnit jen při ručním řazení. Přepněte Zobrazení → Ručně.“ |
| Zanořit (Ctrl+], menu, Tab v řádku přidání) | vypnuté. „Předchozí sourozenec“ podle `rank` by nebyl ten, který je vidět nad řádkem. |
| Vynořit, přesun do jiného oddílu (M), tažení oddílů | beze změny, nezávisí na pořadí úkolů |

Kdyby šlo táhnout v seřazeném seznamu, úkol by po upuštění „odskočil“ zpět na místo podle termínu. Vypadalo by to jako chyba.

### 3.4 „Skrýt dokončené“

- Skryje skupinu „Dokončené (n)“ i dokončené pod-úkoly v otevřených úkolech.
- Právě dokončený úkol ještě 600 ms **„dohasíná“** na místě (MVP) a teprve potom zmizí. Uživatel tak vidí, co se stalo, a toast „Dokončeno · Zpět“ dává smysl.
- Průběh u rodiče („1/2“) a počty se dál počítají se všemi úkoly. Skrytí mění pohled, ne data.
- Úkol, jehož všechny pod-úkoly jsou skryté, nejde rozbalit, protože by pod ním nic nebylo.

Pohledy „Dnes“, „Nadcházející“ a detail úkolu (S3) zůstávají v ručním pořadí a ukazují vše. Volba patří seznamu projektu.

## 4. Testy

| Úroveň | Soubor | Co hlídá |
|---|---|---|
| unit (doména) | `tree-moves-dates.test.js` | `dueKind` včetně změny letního času; `sortTasks`: termín, priorita, shody, nemění vstup |
| unit (doména) | `projects-sections.test.js` | výchozí oddíl v jazyce klienta |
| integrační | `commands.test.js`, `transfer.test.js` | `sectionName` při založení projektu; import CSV i JSON s `locale: 'en'` → „Tasks“, „Untitled“ |
| komponentové | `i18n/i18n.test.js` | shoda katalogů, parametry, plurály (0, 1, 3, 5), `resolveLocale`, data v obou jazycích |
| komponentové | `LanguageSwitcher.test.jsx`, `TaskRow.test.jsx`, `views.test.jsx`, `TrashPage.test.jsx`, `NewProjectDialog.test.jsx` | přepnutí na angličtinu překreslí texty a nastaví `<html lang>`; anglické štítky, pohledy, koš; nový projekt posílá „Tasks“ |
| komponentové | `features/project/viewOptions.test.jsx` | `sectionRows` s řazením a skrytím (i „dohasínající“ úkol a průběh rodiče); menu ukládá volbu pro projekt, tlačítko ukazuje stav |
| E2E | `e2e/i18n-sorting.spec.js` | přepnutí na angličtinu, `lang` po obnovení stránky, oddíl „Tasks“, axe; řazení podle termínu / priority, toast u Alt+↓, skrytí dokončených, volba přežije obnovení stránky, axe s otevřeným menu |

Při běhu celé sady E2E se ukázal **závod v testu N2**: `count()` v Playwrightu nečeká, a když se seznam projektů v navigaci ještě nenačetl, test našel 0 projektů. Test teď nejdřív počká na první projekt. Chyba byla v testu, ne v aplikaci.

## 5. Omezení

- **Manifest PWA** (`lang`, popis) je česky. Manifest je statický soubor a jazyk instalované aplikace se nemění podle volby v aplikaci.
- **Přihlašovací stránka** nemá přepínač jazyka. Řídí se jazykem prohlížeče nebo volbou uloženou z dřívějška. (Od N11 totéž platí pro registraci.)
- Název souboru zálohy zůstává `onward-zaloha-….json` v obou jazycích.
- Řazení a skrytí se nepřenáší mezi zařízeními (záměrně, viz 3.2).

## 6. Kudy do kódu

| Soubor | Obsah |
|---|---|
| `apps/web/src/i18n/index.js` | `translate`, `t`, `useT`, `useLocale`, `useLocaleStore`, `resolveLocale`, `useLocaleSync` |
| `apps/web/src/i18n/dates.js` | `dueLabel`, `shortDate`, `longDate`, `dayHeading`, `formatDate`, `formatTime` |
| `apps/web/src/i18n/messages/*.js` | katalogy (`common.js` = sdílené) |
| `apps/web/src/features/language/LanguageSwitcher.jsx` | přepínač v D4 |
| `apps/web/src/format.js`, `apps/web/src/errors.js` | `count`, `describeDeletion`, `completedMessage`; `errorMessage`, `nameError` nad katalogem |
| `packages/domain/src/dates.js` | `dueKind` (bez textů) |
| `packages/domain/src/commands/projects.js` | `DEFAULT_NAMES`, `sectionName` v `project.create` |
| `packages/domain/src/tree.js` | `SORT_MODES`, `compareTasksBy`, `sortTasks` |
| `apps/web/src/features/project/viewPrefs.js`, `ViewOptionsMenu.jsx`, `model.js` | N9 |
| `apps/web/src/features/project/useTaskActions.js` | zanoření a Alt+↑/↓ jen při ručním řazení |
