# Onward — produktová vize a vizuální koncept

Verze 1.0 · 15. 11. 2026 · stav: návrh pro vývoj (žádný produkční kód)

| Role | Výstup v dokumentu |
|---|---|
| Produktový stratég | kap. 1–3 |
| UX návrhář | kap. 3.2, 4 |
| UI / vizuální návrhář | kap. 5, 6, náhled `preview/onward-preview.html` |
| Architekt témat | kap. 7, složka `tokens/` |
| Kritik / reviewer | příloha A (připomínky a jejich zapracování) |

Doplňující rozhodnutí zadavatele (odpovědi na úvodní otázky):

- platforma: web, plně responzivní (desktop i mobil rovnocenně),
- atributy úkolu: priorita, termín, poznámka (štítky ne),
- dokončení všech pod-úkolů nadřazený úkol **neuzavře**; ukazatel `3/3` svítí, dokud ho uživatel neuzavře sám,
- pod-úkoly lze zanořovat libovolně hluboko,
- rozhraní česky, angličtina v roadmapě.

---

## 1. Vize a hodnota produktu

**Onward je osobní seznam úkolů, ve kterém je struktura práce vidět na první pohled a každá běžná akce trvá jen chvilku.**

Většina To-Do aplikací stojí na jednom ze dvou extrémů. Jedny jsou ploché seznamy, které se po pár týdnech rozpadnou. Druhé jsou nástroje na řízení projektů, kde je víc nastavení než úkolů. Onward stojí mezi nimi. Pevná struktura **Projekt → Oddíl → Úkol → pod-úkoly (libovolně hluboko)** dává práci tvar, ale nic dalšího k ní nepřidává.

**Hlavní hodnota:** přehled (co je rozpracované a kde) a rychlost (přidat, dokončit, přesunout). Nic navíc.

**Měřítka úspěchu MVP (pro autora):**

- přidání úkolu ≤ 3 s od stisku `N` po `Enter`,
- dokončení úkolu = 1 klik nebo 1 klávesa,
- přesun úkolu do jiného oddílu ≤ 2 interakce (tažení nebo `M` → výběr),
- po měsíci používání stále jediný seznam úkolů autora.

## 2. Cílová skupina a principy produktu

### Cílová skupina

| Skupina | Popis | Co potřebuje |
|---|---|---|
| **Primární: autor** | Technicky zdatný jednotlivec. Vede 3–10 osobních projektů (domácnost, vedlejší projekt, cesta, kurz). Pracuje na desktopu, rychle doplňuje z mobilu. | Klávesnici, rychlé zadání, přehled oddílů, žádnou administraci. |
| Sekundární | Lidé s podobnými osobními projekty, kterým vadí přeplněné nástroje. | Jasnou strukturu bez učení, příjemný vzhled. |
| Mimo cíl | Týmy, správa práce pro více lidí, GTD s kontexty, kalendářoví plánovači. | – |

### Proč Onward existuje

1. Autor potřebuje jedno místo pro osobní projekty, ve kterém zapíše úkol za pár sekund a za týden ho zase najde.
2. Hierarchie má být čitelná okem: projekt, oddíl, úkol a pod-úkol se odliší typografií a odsazením, ne dekorací.
3. Rychlost má přednost před funkcemi: co nejde udělat nejvýš třemi interakcemi nebo jednou zkratkou, do základní verze nepatří.
4. Barva nese význam jen spolu s ikonou nebo textem a celý vzhled stojí na pojmenovaných tokenech, takže nové téma znamená nové hodnoty, ne nový design.
5. Dokončení, přesun a smazání úkolu jde vrátit. Smazání oddílu nebo projektu se potvrzuje.

### Principy (pro rozhodování o funkcích a designu)

| Princip | Důsledek v návrhu |
|---|---|
| **Rychlost před funkcemi** | Inline přidávání, zkratky pro všechny běžné akce, žádné povinné pole kromě názvu. |
| **Struktura je vidět** | Každá úroveň hierarchie má vlastní typografický styl, kontejner a odsazení (kap. 5.4). |
| **Klid** | Akcentová červená jen pro primární akci, výběr, zaškrtnutí a průběh. Ostatní je neutrální. |
| **Vratnost** | Dokončení, přesun i smazání úkolu jde vrátit toastem „Zpět“ nebo `Ctrl+Z`. Mazání oddílu nebo projektu se potvrzuje dialogem s počty. |
| **Přístupnost** | WCAG 2.2 AA, plné ovládání klávesnicí, jednoklávesové zkratky jdou vypnout, význam nikdy jen barvou. |
| **Tokeny od začátku** | Komponenty nepoužívají hex hodnoty, jen sémantické tokeny (kap. 7). |

## 3. Rozsah MVP vs. roadmapa

### 3.1 MVP: co obsahuje

| Oblast | V MVP |
|---|---|
| Projekty | vytvořit (jen název, vznikne s jedním oddílem „Úkoly“), přejmenovat, řadit, archivovat / obnovit, smazat |
| Oddíly | vytvořit, přejmenovat, řadit, sbalit / rozbalit (pamatuje se), smazat |
| Úkoly a pod-úkoly | jeden typ entity: název, hotovo, priorita (žádná / nízká / střední / vysoká), termín (datum bez času), poznámka (prostý text), libovolné zanoření |
| Práce s úkoly | inline přidání, dokončení, přesun (tažení + „Přesunout do…“), zanoření / vynoření, smazání, „Zpět“ |
| Zobrazení | seznam oddílů pod sebou, detail úkolu (panel / celá obrazovka), dokončené úkoly sbalené na konci oddílu |
| Ovládání | myš, dotyk, klávesové zkratky + nápověda `?` s vypínačem jednoklávesových zkratek |
| Vzhled | výchozí téma **Onward červené – světlé**, tokenová architektura připravená na další témata |
| Jazyk | čeština |

Atributy entit:

| Entita | Atributy (uživatelské) | Systémové |
|---|---|---|
| Projekt | název | pořadí, stav (aktivní / archivovaný), vytvořeno |
| Oddíl | název | pořadí, sbaleno |
| Úkol / pod-úkol | název (povinný, 1 řádek), priorita, termín, poznámka | hotovo + datum dokončení, pořadí mezi sourozenci, rodič (oddíl nebo úkol), vytvořeno |

### 3.2 Pravidla práce s hierarchií (MVP)

**Invarianty**

- Každý úkol patří do právě jednoho oddílu. Pod-úkol patří do oddílu svého kořenového úkolu.
- Projekt má vždy aspoň jeden oddíl. Nový projekt vznikne s oddílem „Úkoly“. Poslední oddíl nejde smazat (položka menu je neaktivní s vysvětlením).
- Pod-úkol je plnohodnotný úkol se stejnými atributy. Hloubka zanoření není omezená.
- **Hotový úkol má vždy všechny potomky hotové.**
- **Počty** u oddílů, projektů a v navigaci = otevřené úkoly nejvyšší úrovně. Pod-úkoly se počítají jen v ukazateli `n/m` u svého rodiče.

**Dokončování**

| Situace | Chování |
|---|---|
| Dokončím všechny pod-úkoly | Rodič zůstane otevřený. Ukazatel se změní na `✓ 3/3` (ikona + zelená). Uzavření je na uživateli. |
| Dokončím rodiče s otevřenými potomky | Dokončí se i všichni otevření potomci. Toast „Dokončeno včetně 2 pod-úkolů · Zpět“. |
| Znovu otevřu pod-úkol hotového rodiče | Znovu se otevřou i všichni hotoví předci (kvůli invariantu). |
| Znovu otevřu rodiče | Potomci zůstanou ve svém stavu. |
| Ukazatel `n/m` | Počítá jen **přímé** potomky. Hlubší úrovně mají vlastní ukazatel. |
| Kam zmizí dokončený úkol | Úkol nejvyšší úrovně zůstává ve svém oddílu a sbalí se do skupiny „Dokončené (n)“ na konci oddílu (od nejnovějšího). Po znovuotevření se vrátí na původní pozici. |
| Kam zmizí dokončený pod-úkol | Nikam. Zůstává na svém místě pod rodičem, přeškrtnutý. |

**Řazení a přesouvání**

| Akce | Desktop | Mobil | Klávesnice |
|---|---|---|---|
| Změna pořadí úkolu | tažení za úchyt (zobrazí se při najetí nebo fokusu) | dlouhý stisk (300 ms) + pohyb → tažení | `Alt+↑/↓`; na hranici oddílu přeskočí do sousedního |
| Přesun do jiného oddílu téhož projektu | tažení | tažení | `Alt+↑/↓` nebo `M` |
| Přesun do jiného projektu | „Přesunout do…“ | kontextové menu nebo „Přesunout“ ve spodní liště detailu | `M` → hledání → `Enter` |
| Zanořit pod předchozí úkol | menu řádku ⋯ → „Zanořit“ | kontextové menu → „Zanořit“ | `Ctrl+]` |
| Vynořit o úroveň | menu řádku ⋯ → „Vynořit“ | kontextové menu → „Vynořit“ | `Ctrl+[` |
| Pořadí oddílů | tažení hlavičky oddílu | menu oddílu „Posunout nahoru / dolů“ | `Alt+↑/↓` na hlavičce |
| Pořadí projektů | tažení v postranním panelu | menu „Posunout“ | `Alt+↑/↓` v navigaci |

- Úkol se přesouvá vždy s celým podstromem.
- „Přesunout do…“ vloží úkol na **konec** cílového oddílu.
- Přesunutý pod-úkol se stane úkolem nejvyšší úrovně v cílovém oddílu.
- Tažení jen přeřazuje. Zanoření a vynoření jdou přes menu nebo `Ctrl+]` / `Ctrl+[`. Výjimka: při psaní názvu nového řádku zanoří `Tab` (a `Shift+Tab` vynoří), jinde `Tab` jen přesouvá fokus. Tažení s vodorovným posunem pro zanoření je v roadmapě, protože je náchylné k chybám.
- Mobil: **dlouhý stisk bez pohybu** otevře kontextové menu (Zanořit, Vynořit, Přesunout do…, Smazat). **Dlouhý stisk + pohyb** zahájí tažení. Totéž menu je pod ⋯ v detailu úkolu.
- Řazení je v MVP jen ruční. Řazení podle termínu nebo priority je v roadmapě.

**Archivace a mazání**

| Objekt | Archivace | Mazání |
|---|---|---|
| Projekt | Ano. Zmizí z navigace, je v obrazovce Archiv jen pro čtení. Akce: Obnovit, Smazat trvale. | Potvrzovací dialog s počty („Smažou se 3 oddíly a 16 úkolů“). Dialog nabízí archivaci jako bezpečnější volbu. |
| Oddíl | Ne (roadmapa) | Prázdný oddíl: hned + toast „Zpět“. Neprázdný oddíl: dialog s počty. |
| Úkol / pod-úkol | Ne. Místo toho se sbalí mezi Dokončené. | Hned, včetně podstromu. Toast „Zpět“ (8 s). |

`Ctrl+Z` vrací poslední akci až do další změny dat, nezávisle na tom, zda je toast ještě vidět. Koš a obnovení starších akcí v MVP nejsou (roadmapa).

### 3.3 Roadmapa (mimo MVP)

| Horizont | Položka |
|---|---|
| **Další verze** | Tmavé téma (návrh hotový, kap. 7) + volba Systém / Světlé / Tmavé · export / import dat (JSON) jako záloha · angličtina (i18n) |
| Struktura a práce | koš s obnovením · archivace oddílu · šablony oddílů pro nový projekt (např. Backlog · Tento týden · Hotovo) · automatický přesun do zvoleného oddílu při dokončení · přepínač „Skrýt dokončené“ · hromadný výběr a akce · zanoření tažením · řazení podle termínu / priority |
| Pohledy | „Dnes“ a „Nadcházející“ napříč projekty · vyhledávání · filtry · zobrazení tabule (kanban) |
| Atributy | štítky · čas a připomínky · opakované úkoly · barva / ikona projektu · markdown v poznámkách · přílohy |
| Rychlost | rychlé zadání s rozpoznáním („zítra !!“) · globální zkratka / widget |
| Vzhled | další barevná témata · nastavitelná hustota řádků |
| Infrastruktura | uživatelské účty · synchronizace mezi zařízeními · offline režim / PWA · backend a databáze |
| Spolupráce | sdílení projektu · více uživatelů · přiřazování · komentáře |

## 4. Uživatelské toky a obrazovky

### 4.1 Informační architektura

```mermaid
flowchart LR
  S1["S1 Projekty (domů)"] --> S2["S2 Projekt: oddíly a úkoly"]
  S2 --> S3["S3 Detail úkolu"]
  S3 -->|pod-úkol| S3
  S1 --> S4["S4 Archiv"]
  S4 -->|Obnovit| S1
  S1 -.-> D1["D1 Nový projekt"]
  S2 -.-> D2["D2 Potvrzení smazání"]
  S2 -.-> D3["D3 Přesunout do…"]
  S3 -.-> D3
  S2 -.-> D4["D4 Klávesové zkratky (?)"]
```

| ID | Obrazovka / dialog | Obsah | Desktop ≥ 1200 px | Tablet 768–1199 px | Mobil < 768 px |
|---|---|---|---|---|---|
| S1 | Projekty | karty projektů: otevřené / hotové, průběh, nejbližší termín | postranní panel + mřížka karet | panel jako výsuvný | seznam, FAB „Nový projekt“ |
| S2 | Projekt | oddíly pod sebou, úkoly, inline přidání, sbalené dokončené | panel + seznam (max 760 px) | seznam přes celou šířku | seznam, FAB „Přidat úkol“ |
| S3 | Detail úkolu | název, priorita, termín, poznámka, strom pod-úkolů, přesun, smazání | panel vpravo (400 px), seznam viditelný | panel přes seznam | celá obrazovka, spodní lišta akcí |
| S4 | Archiv | archivované projekty, Obnovit / Smazat trvale | v hlavní ploše | stejné | seznam |
| D1 | Nový projekt | jen název | modální dialog | stejné | spodní panel (sheet) |
| D2 | Potvrzení smazání | počet dotčených položek, nevratnost, nabídka archivace | dialog | dialog | dialog |
| D3 | Přesunout do… | hledání + seznam oddílů seskupený po projektech | dialog | dialog | sheet |
| D4 | Zkratky | přehled kláves + přepínač „Jednoklávesové zkratky: zapnuto / vypnuto“ (uloženo lokálně) | overlay | overlay (s klávesnicí) | – |
| E1–E3 | Prázdné stavy | žádný projekt · prázdný projekt · prázdný oddíl | v příslušné obrazovce | | |

Samostatná obrazovka Nastavení v MVP chybí záměrně. Jediná volba navíc (téma) přijde s tmavým tématem.

### 4.2 Klíčové toky

| Tok | Kroky (desktop) | Mobil | Výsledek / zpětná vazba |
|---|---|---|---|
| **Vytvoření projektu** | `P` nebo „+ Nový projekt“ → název → `Enter` | FAB na S1 → sheet | Otevře se S2 nového projektu s oddílem „Úkoly“ a fokusem na „Přidat úkol“. |
| **Přidání oddílu** | „+ Oddíl“ v hlavičce projektu → inline pole na konci → `Enter` | menu projektu „Přidat oddíl“ | Nový oddíl na konci. `Enter` zakládá další, `Esc` končí. |
| **Přidání úkolu** | „+ Přidat úkol“ v oddílu, `+` v hlavičce oddílu nebo `N` (do oddílu s fokusem) → název → `Enter` | FAB → sheet s polem názvu a volbou oddílu (výchozí: poslední použitý) | Pole zůstane otevřené pro další úkol. `Esc` zavře. Prázdný název se neuloží. |
| **Přidání pod-úkolu** | v S3 „+ Přidat pod-úkol“, nebo v seznamu při psaní názvu nového řádku `Tab` (zanoří pod úkol nad ním) | v S3 „+ Přidat pod-úkol“ | Ukazatel rodiče se aktualizuje (`1/4`). |
| **Dokončení** | klik na kruh, nebo `Mezerník` / `X` na řádku s fokusem | klepnutí na kruh (zásahová plocha 44 px) | Přeškrtnutí → po 600 ms přesun do „Dokončené (n)“ (jen úkoly nejvyšší úrovně). Toast „Zpět“. |
| **Přesun** | tažení za úchyt, nebo `M` / ikona „Přesunout do…“ | dlouhý stisk + pohyb → tažení, nebo kontextové menu / „Přesunout“ v detailu | Při tažení se cílová pozice ukazuje čarou ve stylu `primary`. Po přesunu přes D3 toast „Přesunuto do Backlog · Zpět“. |
| **Zobrazení detailu** | klik na řádek mimo kruh / `Enter` | klepnutí na řádek | Vybraný řádek má pozadí `bg-selected` a levý pruh. `Esc` zavře. |
| **Smazání** | menu řádku / `Del` | spodní lišta detailu | Úkol: hned + toast. Oddíl s obsahem nebo projekt: D2. |

### 4.3 Klávesové zkratky (MVP)

| Klávesa | Akce | Klávesa | Akce |
|---|---|---|---|
| `N` | nový úkol | `Alt+↑/↓` | posunout položku |
| `P` | nový projekt | `Ctrl+]` / `Ctrl+[` | zanořit / vynořit |
| `↑/↓` nebo `J/K` | pohyb po řádcích, `→/←` rozbalit / sbalit | `M` | přesunout do… |
| `Mezerník` / `X` | dokončit / znovu otevřít | `Del` | smazat |
| `Enter` | vybrat a otevřít detail / uložit | `Ctrl+Z` | zpět (poslední akce) |
| `Esc` | zavřít / zrušit | `?` | nápověda zkratek |

- Seznam úkolů je **jedna zastávka** klávesy `Tab` (roving tabindex). Uvnitř se pohybuje šipkami, `Tab` vede na další oblast (panel detailu, navigace).
- Klávesy působí na **řádek s fokusem**, ne na řádek otevřený v detailu.
- Zkratky fungují jen mimo textová pole. Výjimka: `Tab` / `Shift+Tab` při psaní názvu nového řádku.
- Jednoklávesové zkratky (`N`, `P`, `M`, `X`, `J/K`, `?`) jdou v D4 vypnout (WCAG 2.1.4). Zkratky s modifikátorem fungují dál. D4 se otevírá i tlačítkem „Klávesové zkratky“ v menu projektu, takže zůstane dostupný i po vypnutí `?`.

## 5. Design systém

Úplná živá ukázka: `preview/onward-preview.html` (otevřít v prohlížeči, přepínač tématu nahoře). Tabulky v této kapitole jsou vygenerované ze stejných dat jako `tokens/*.json` a CSS náhledu.

![Design systém – světlé téma](preview/screens/red-light-sheet.png)

### 5.1 Paleta: primitivní tokeny

<!--GEN:prim:BEGIN-->
| Rodina | Stupně (hex) |
|---|---|
| `red` | 50 `#FFF5F5` · 100 `#FFE4E4` · 200 `#FFC9C9` · 300 `#F7A1A1` · 400 `#EE6B6B` · 500 `#E03A3A` · 600 `#C62828` · 700 `#A51F1F` · 800 `#821A1A` · 900 `#5E1414` · 950 `#2E1515` |
| `neutral` | 0 `#FFFFFF` · 50 `#FAF8F7` · 100 `#F4F1F0` · 200 `#E8E3E2` · 300 `#D6CFCE` · 400 `#ADA5A4` · 450 `#8C8483` · 500 `#6F6766` · 600 `#554D4C` · 700 `#463F3E` · 800 `#2E2928` · 850 `#241F1F` · 900 `#1B1717` · 950 `#121010` |
| `green` | 50 `#EEF8F2` · 400 `#5CC08A` · 700 `#1E7A4C` · 900 `#123D27` |
| `amber` | 50 `#FFF7E6` · 400 `#F2B441` · 700 `#8A5700` · 900 `#4A3000` |
| `overlay` | light `#12101073` · dark `#000000A6` |
<!--GEN:prim:END-->

Pravidla pro červenou:

- **Akcent (`primary`)** = `red-600 #C62828`. Patří jen na primární tlačítko, zaškrtnutý checkbox, průběh projektu, aktivní navigaci, vybraný řádek a fokus. Na obrazovce smí být **nejvýš jedno** plné červené tlačítko.
- **Chyba (`danger`)** je samostatný token (`red-700`), i když se v červeném tématu odstínem blíží akcentu. Proto se nikdy nezobrazuje bez ikony ⚠ / 🗑 a textu. V jiném tématu se od akcentu oddělí sám.
- **Termín „Zítra“** a další budoucí termíny jsou neutrální (`text-muted`). Akcentovou barvu má jen „Dnes“, aby vedle `!!!` Vysoká nestály dva různé významy ve stejné barvě.
- **Po termínu** je `warning` (jantarová + ikona hodin + text „Po termínu“), ne červená. Tím se omezí „červený šum“.

### 5.2 Sémantické tokeny

<!--GEN:sem:BEGIN-->
| CSS proměnná | Role | Světlé (`onward-red-light`) | Tmavé (`onward-red-dark`) |
|---|---|---|---|
| `--color-bg-canvas` | pozadí aplikace | neutral.50 `#FAF8F7` | neutral.950 `#121010` |
| `--color-bg-sunken` | postranní panel | neutral.100 `#F4F1F0` | neutral.950 `#121010` |
| `--color-bg-surface` | karty, panely | neutral.0 `#FFFFFF` | neutral.900 `#1B1717` |
| `--color-bg-raised` | dialogy, menu | neutral.0 `#FFFFFF` | neutral.850 `#241F1F` |
| `--color-bg-hover` | hover řádku | neutral.100 `#F4F1F0` | neutral.800 `#2E2928` |
| `--color-bg-selected` | vybraná položka | red.50 `#FFF5F5` | red.950 `#2E1515` |
| `--color-bg-inverse` | toast | neutral.900 `#1B1717` | neutral.100 `#F4F1F0` |
| `--color-bg-scrim` | ztmavení pod dialogem | overlay.light `#12101073` | overlay.dark `#000000A6` |
| `--color-text` | hlavní text | neutral.900 `#1B1717` | neutral.100 `#F4F1F0` |
| `--color-text-secondary` | hlavičky oddílů, popisky | neutral.600 `#554D4C` | neutral.300 `#D6CFCE` |
| `--color-text-muted` | meta údaje | neutral.500 `#6F6766` | neutral.400 `#ADA5A4` |
| `--color-text-disabled` | neaktivní (bez nároku na kontrast) | neutral.400 `#ADA5A4` | neutral.600 `#554D4C` |
| `--color-text-on-primary` | text na primární | neutral.0 `#FFFFFF` | neutral.950 `#121010` |
| `--color-text-inverse` | text toastu | neutral.50 `#FAF8F7` | neutral.900 `#1B1717` |
| `--color-text-accent` | aktivní navigace, odkazy, „Dnes“ | red.700 `#A51F1F` | red.300 `#F7A1A1` |
| `--color-border-subtle` | oddělovače řádků | neutral.200 `#E8E3E2` | neutral.800 `#2E2928` |
| `--color-border` | okraje polí a tlačítek | neutral.300 `#D6CFCE` | neutral.700 `#463F3E` |
| `--color-border-strong` | okraj checkboxu | neutral.500 `#6F6766` | neutral.400 `#ADA5A4` |
| `--color-border-input` | okraj polí (Termín, Poznámka, hledání) | neutral.450 `#8C8483` | neutral.450 `#8C8483` |
| `--color-focus-ring` | fokus klávesnice | red.600 `#C62828` | red.400 `#EE6B6B` |
| `--color-primary` | primární tlačítko, zaškrtnutí, průběh | red.600 `#C62828` | red.400 `#EE6B6B` |
| `--color-primary-hover` | hover | red.700 `#A51F1F` | red.300 `#F7A1A1` |
| `--color-primary-pressed` | stisk | red.800 `#821A1A` | red.200 `#FFC9C9` |
| `--color-primary-subtle` | jemné akcentové pozadí | red.100 `#FFE4E4` | red.950 `#2E1515` |
| `--color-primary-subtle-text` | text na subtle | red.800 `#821A1A` | red.200 `#FFC9C9` |
| `--color-success` | kompletní pod-úkoly (3/3) | green.700 `#1E7A4C` | green.400 `#5CC08A` |
| `--color-success-subtle` | pozadí štítku | green.50 `#EEF8F2` | green.900 `#123D27` |
| `--color-warning` | po termínu | amber.700 `#8A5700` | amber.400 `#F2B441` |
| `--color-warning-subtle` | pozadí štítku | amber.50 `#FFF7E6` | amber.900 `#4A3000` |
| `--color-danger` | chyby, mazání | red.700 `#A51F1F` | red.300 `#F7A1A1` |
| `--color-danger-subtle` | pozadí chyb, štítek vysoké priority | red.50 `#FFF5F5` | red.950 `#2E1515` |
| `--color-priority-high` | priorita !!! | red.700 `#A51F1F` | red.300 `#F7A1A1` |
| `--color-priority-medium` | priorita !! | amber.700 `#8A5700` | amber.400 `#F2B441` |
| `--color-priority-low` | priorita ! | neutral.600 `#554D4C` | neutral.300 `#D6CFCE` |
<!--GEN:sem:END-->

### 5.3 Kontrast (WCAG 2.2 AA, ověřeno výpočtem)

Text ≥ 4,5 : 1, ovládací prvky a fokus ≥ 3 : 1. Stejné páry jsou ve strojově čitelné podobě v `tokens/contrast-pairs.json` a tvoří kontrakt pro každé další téma.

<!--GEN:con:BEGIN-->
| Pár (popředí / pozadí) | Min. | Světlé | Tmavé |
|---|---|---|---|
| Text / surface | 4.5:1 | 17.77 ✔ | 15.82 ✔ |
| Text / canvas | 4.5:1 | 16.79 ✔ | 16.88 ✔ |
| Sekundární text / surface | 4.5:1 | 8.23 ✔ | 11.57 ✔ |
| Tlumený text (meta) / surface | 4.5:1 | 5.51 ✔ | 7.36 ✔ |
| Tlumený text / sidebar | 4.5:1 | 4.91 ✔ | 7.85 ✔ |
| Tlumený text / hover řádku | 4.5:1 | 4.91 ✔ | 5.94 ✔ |
| Text tlačítka / primary | 4.5:1 | 5.62 ✔ | 6.28 ✔ |
| Text tlačítka / primary hover | 4.5:1 | 7.46 ✔ | 9.54 ✔ |
| Akcentový text, odkaz / surface | 4.5:1 | 7.46 ✔ | 8.94 ✔ |
| Text / primary-subtle (badge) | 4.5:1 | 8.27 ✔ | 11.71 ✔ |
| Text / vybraná položka | 4.5:1 | 16.62 ✔ | 15.14 ✔ |
| Success text / surface | 4.5:1 | 5.33 ✔ | 7.92 ✔ |
| Success / success-subtle | 4.5:1 | 4.91 ✔ | 5.44 ✔ |
| Warning text / surface | 4.5:1 | 6.10 ✔ | 9.63 ✔ |
| Warning / warning-subtle | 4.5:1 | 5.72 ✔ | 6.64 ✔ |
| Danger text / surface | 4.5:1 | 7.46 ✔ | 8.94 ✔ |
| Danger / danger-subtle | 4.5:1 | 6.97 ✔ | 8.56 ✔ |
| Priorita vysoká / surface | 4.5:1 | 7.46 ✔ | 8.94 ✔ |
| Priorita střední / surface | 4.5:1 | 6.10 ✔ | 9.63 ✔ |
| Priorita nízká / surface | 4.5:1 | 8.23 ✔ | 11.57 ✔ |
| Okraj checkboxu / surface (UI 3:1) | 3.0:1 | 5.51 ✔ | 7.36 ✔ |
| Focus ring / surface (UI 3:1) | 3.0:1 | 5.62 ✔ | 5.88 ✔ |
| Focus ring / canvas (UI 3:1) | 3.0:1 | 5.31 ✔ | 6.28 ✔ |
| Zaškrtnutý checkbox / surface (UI 3:1) | 3.0:1 | 5.62 ✔ | 5.88 ✔ |
| Štítek !!! Vysoká | 4.5:1 | 6.97 ✔ | 8.56 ✔ |
| Štítek !! Střední | 4.5:1 | 5.72 ✔ | 6.64 ✔ |
| Štítek ! Nízká | 4.5:1 | 7.32 ✔ | 9.34 ✔ |
| Aktivní navigace (akcent / selected) | 4.5:1 | 6.97 ✔ | 8.56 ✔ |
| Meta údaje ve vybraném řádku | 4.5:1 | 5.16 ✔ | 7.04 ✔ |
| Akcentový text / canvas (mobil „Zpět“) | 4.5:1 | 7.04 ✔ | 9.54 ✔ |
| Plné destruktivní tlačítko | 4.5:1 | 7.46 ✔ | 8.94 ✔ |
| Toast | 4.5:1 | 16.79 ✔ | 15.82 ✔ |
| Okraj checkboxu / hover řádku (UI 3:1) | 3.0:1 | 4.91 ✔ | 5.94 ✔ |
| Okraj checkboxu / vybraný řádek (UI 3:1) | 3.0:1 | 5.16 ✔ | 7.04 ✔ |
| Okraj pole / surface (UI 3:1) | 3.0:1 | 3.66 ✔ | 4.86 ✔ |
| Okraj pole / dialog (UI 3:1) | 3.0:1 | 3.66 ✔ | 4.45 ✔ |
| Tlumený text / canvas | 4.5:1 | 5.21 ✔ | 7.85 ✔ |
| Tlumený text / dialog | 4.5:1 | 5.51 ✔ | 6.74 ✔ |
| Akcentový text / hover | 4.5:1 | 6.64 ✔ | 7.22 ✔ |
| Ikona prázdného stavu (UI 3:1) | 3.0:1 | 6.20 ✔ | 8.56 ✔ |
| Focus ring / vybraný řádek (UI 3:1) | 3.0:1 | 5.26 ✔ | 5.63 ✔ |
| Focus ring / hover (UI 3:1) | 3.0:1 | 5.00 ✔ | 4.75 ✔ |
| Focus ring / sidebar (UI 3:1) | 3.0:1 | 5.00 ✔ | 6.28 ✔ |
<!--GEN:con:END-->

### 5.4 Typografie a odlišení hierarchie

Písmo **Inter** (záložní `system-ui`), tabulkové číslice pro počty. Mono jen pro klávesové zkratky.

| Úroveň / role | Velikost / řádkování / řez | Kontejner a odlišení |
|---|---|---|
| **Projekt** (nadpis S2) | 24/32 · 600 | nad oddíly. Drobečková navigace „Projekty ›“ |
| **Oddíl** | 12/16 · 600 · VERZÁLKY · prostrkání 0,06 em · `text-secondary` | vlastní karta (`surface`, `radius-lg`, `shadow-sm`), hlavička s počtem a šipkou sbalení |
| **Úkol** | 15/22 · 400 (mobil 16/24) · `text` | řádek v kartě, oddělovač `border-subtle` |
| **Pod-úkol** | 14/20 · 400 (mobil 15/22) | odsazení 28 px na úroveň (jen desktop a tablet), šipka rozbalení |
| Nadpis detailu | 20/28 · 600 | panel |
| Meta (štítky) | 12/16 · 500 | pod názvem úkolu |
| Tlačítko | 14/20 · 500 | – |

Pravidla pro libovolné zanoření:

- **Desktop / tablet S2:** strom jde rozbalovat šipkami. Odsazení roste do 3. úrovně, hlubší úrovně už se dál neodsazují. Uzel s potomky má vždy šipku a ukazatel `n/m`. Řádek zanořený `Ctrl+]` zůstane vidět, protože se rodič automaticky rozbalí.
- **Detail S3:** ukazuje celý podstrom vybraného úkolu se stejným pravidlem odsazení. Šipka „Otevřít“ (›) přepne panel na detail pod-úkolu.
- **Drobečková navigace** v panelu nebo na mobilu se zkracuje na „Projekt › … › rodič“. Celou cestu ukáže tooltip nebo klepnutí na „…“.
- **Mobil S2:** jen úkoly nejvyšší úrovně s ukazatelem `n/m`. Klepnutí otevře S3, kde se ukazuje jedna úroveň pod-úkolů. Hlubší úroveň otevře šipka › jako další obrazovku.

### 5.5 Mezery, zaoblení, stíny, pohyb

| Kategorie | Tokeny |
|---|---|
| Mezery (4px mřížka) | `space-1` 4 · `space-2` 8 · `space-3` 12 · `space-4` 16 · `space-5` 20 · `space-6` 24 · `space-8` 32 · `space-10` 40 · `space-12` 48 |
| Zaoblení | `radius-sm` 4 (štítky) · `radius-md` 8 (tlačítka, pole, řádky) · `radius-lg` 12 (karty, oddíly) · `radius-xl` 16 (dialogy) · `radius-full` (checkbox, počty) |
| Stíny | `shadow-sm` karty · `shadow-md` panel detailu, hover karty · `shadow-lg` dialog, toast, FAB. V tmavém tématu jsou stíny tmavší a doplněné obrysem. |
| Pohyb | `duration-fast` 120 ms (hover), `duration-base` 200 ms (sbalení, přesun), `easing-standard` `cubic-bezier(.2,0,0,1)`. Při `prefers-reduced-motion` se animace vypnou. |
| Rozměry | výška ovládacích prvků 36 px (mobil 44 px) · zásahová plocha 32 px (mobil 44 px, včetně řádku „Dokončené (n)“) · checkbox 20 px (mobil 22 px) · postranní panel 248 px · panel detailu 400 px |
| Okraje | `border-subtle` oddělovače · `border` tlačítka s textem a karty · `border-input` textová pole a segmentový přepínač (≥ 3 : 1) · `border-strong` checkbox |

### 5.6 Komponenty

| Komponenta | Anatomie | Stavy | Přístupnost |
|---|---|---|---|
| **Karta úkolu (řádek)** | [úchyt — v levém okraji, při najetí / fokusu] [šipka — vždy u řádku s potomky, jinak prázdný slot] [checkbox] název / štítky [akce: Přesunout, ⋯] | výchozí · hover (úchyt + akce viditelné) · fokus klávesnice (2px prstenec `focus-ring` uvnitř řádku) · vybraný (`bg-selected` + levý pruh 3 px) · hotový (přeškrtnutí + `text-muted`) · tažený (`shadow-lg`) | Oddíl obsahuje `role=tree` s `aria-labelledby` na název oddílu. Úkol je `treeitem` s `aria-level`, `aria-expanded` a `aria-selected`. Roving tabindex. |
| **Hlavička oddílu** | [šipka] NÁZEV [počet otevřených úkolů nejvyšší úrovně] … [+] [⋯] | rozbalený · sbalený · cíl přetažení (čárkovaný obrys `primary`) | `<h2>` + tlačítko s `aria-expanded` a `aria-label` „Sbalit oddíl Backlog“ |
| **Checkbox** | kruh 20 px, obrys `border-strong`, zaškrtnutý = výplň `primary` + fajfka v barvě `text-on-primary` (maska, takže barvu mění téma) | výchozí · hover (`primary-subtle`) · hotovo · fokus · neaktivní | `role=checkbox`, `aria-checked`, `aria-label` „Dokončit: <název>“ / „Znovu otevřít: <název>“. Význam nese fajfka, ne barva. |
| **Tlačítka** | primární · sekundární · ghost · destruktivní (obrys / plné, vždy s ikonou koše a slovesem) · ikonové | výchozí · hover · stisk · fokus (2px prstenec `focus-ring` s odsazením 2 px) · neaktivní | ikonová tlačítka mají `aria-label` a tooltip se zkratkou |
| **Štítky (meta)** | priorita `!!!` Vysoká / `!!` Střední / `!` Nízká · termín (kalendář) · po termínu (hodiny + text) · pod-úkoly `n/m` · poznámka (ikona) | priorita a „po termínu“ mají jemné pozadí. Úplné pod-úkoly = `✓ n/m` zeleně. | Úroveň priority nese počet vykřičníků **a** text. Vykřičníky mají `aria-hidden`. Na mobilu se ukazuje jen `!!!` a text „Priorita vysoká“ je skrytý pro čtečky (`.sr-only`). Stejně ikona poznámky. |
| **Řádek přidání** | „+ Přidat úkol“ → pole s nápovědou `Enter` / `Esc` | klidový · aktivní (fokusový prstenec) · chyba (prázdný název: ikona + text) | pole má `aria-label` s názvem oddílu. `Tab` / `Shift+Tab` zde zanoří / vynoří. |
| **Karta projektu** | název · počty · průběh · hotovo „7 z 16“ · nejdůležitější termín | výchozí · hover (`shadow-md`) · fokus | průběh je `progressbar` s textovou hodnotou |
| **Toast** | ikona · zpráva · „Zpět“ | 8 s, při hoveru / fokusu se nezavře | `role=status`. Vrácení nezávisí na toastu: `Ctrl+Z` platí až do další změny dat. |
| **Dialog** | ikona · nadpis-otázka · počty · [Zrušit] [Akce] na ztmavení `bg-scrim` | – | fokus začíná na „Zrušit“ u destruktivních akcí, `Esc` zavře |
| **Prázdné stavy** | ikona v jemném akcentovém čtverci · nadpis · jedna věta · jedna akce (+ zkratka) | žádný projekt · prázdný projekt · prázdný oddíl (kompaktní, uvnitř karty) | text, ne jen ilustrace |

Kódování stavů (žádný význam jen barvou):

| Význam | Barva (token) | Druhý nositel |
|---|---|---|
| Priorita vysoká / střední / nízká | `priority-high` / `-medium` / `-low` | `!!!` / `!!` / `!` + slovo |
| Po termínu | `warning` | ikona hodin + „Po termínu · 12. 11.“ |
| Termín dnes / zítra | `text-accent` / `text-muted` | ikona kalendáře + slovo „Dnes“ / „Zítra“ |
| Všechny pod-úkoly hotové | `success` | ikona ✓ + „3/3“ |
| Hotový úkol | `primary` (checkbox) | fajfka + přeškrtnutí |
| Chyba | `danger` | ikona ⚠ + věta s řešením |
| Vybraný řádek / aktivní projekt | `bg-selected` + `primary` | levý pruh 3 px + tučnější písmo (navigace), `aria-current` |

## 6. Vizuální návrhy hlavních obrazovek

Statické mockupy v rozlišení 1280 × 800 (desktop) a 390 × 844 (mobil), výchozí téma. Zdroj: `preview/onward-preview.html`, obrázky v `preview/screens/`.

### S1 · Seznam projektů

![S1 – Projekty, desktop](preview/screens/red-light-s1.png)

### S2 · Detail projektu s oddíly a úkoly

![S2 – Projekt, desktop](preview/screens/red-light-s2.png)

Na ukázce je hover řádek (úchyt a akce), rozbalený úkol s pod-úkoly ve dvou úrovních, šipky u všech úkolů s potomky, ukazatele `1/3` a `✓ 3/3`, štítky priority a termínu, „Po termínu“, sbalené „Dokončené (2)“ a sbalený oddíl Později. Počty v hlavičkách (3 + 2 + 4) dávají 9 otevřených úkolů projektu z navigace a S1.

### S3 · Detail úkolu s pod-úkoly

![S3 – Detail úkolu, desktop](preview/screens/red-light-s3.png)

### Mobil · S1 → S2 → S3

| S1 Projekty | S2 Projekt | S3 Úkol |
|---|---|---|
| ![](preview/screens/red-light-m1.png) | ![](preview/screens/red-light-m2.png) | ![](preview/screens/red-light-m3.png) |

### Dialogy a prázdné stavy

![Prázdný stav, potvrzení smazání, Přesunout do…](preview/screens/red-light-st.png)

## 7. Koncept theming systému

### 7.1 Tři vrstvy tokenů

```mermaid
flowchart LR
  P["1 · Primitivní<br/>red-600, neutral-900, space-4…<br/>(paleta, beze smyslu)"] --> S["2 · Sémantické<br/>color-primary, color-text-muted…<br/>(role; JEDINÉ, co mění téma)"]
  S --> C["3 · Komponentové<br/>checkbox-size, task-indent…<br/>(jen výjimky, odkazují na 2)"]
  C --> UI["Komponenty"]
  S --> UI
```

| Vrstva | Soubor | Kdo ji mění | Pravidlo |
|---|---|---|---|
| Primitivní | `tokens/primitives.json` | design systém | Přidat škálu smí kdokoli. Komponenty ji **nesmí** použít přímo. |
| Základní netbarevné | `tokens/base.json` | design systém | Typografie, mezery, zaoblení, pohyb jsou společné. Téma je smí přepsat (např. stíny). |
| Sémantické | `tokens/themes/<id>.json` | téma | Každé téma musí definovat **všechny** sémantické tokeny a splnit `contrast-pairs.json`. |
| Komponentové | v kódu komponent | vývoj | Jen tam, kde je potřeba odlišit kontext (mobil / desktop). Odkazují na sémantické tokeny. |

**Pojmenování:** `kategorie.role.varianta` → CSS `--kategorie-role-varianta`. Varianta `default` se v CSS vynechává (`color.primary.default` → `--color-primary`). Formát souborů je W3C Design Tokens (DTCG): reference `{color.red.600}`, `$type`, `$value`. Lze ho převést nástrojem Style Dictionary nebo jednoduchým skriptem.

**Aplikace tématu:** atribut `data-theme="<id>"` na `<html>`. Témata jsou bloky `[data-theme="…"] { --color-…: var(--red-600); }`. Přepnutí = změna jednoho atributu, bez znovunačtení. Volba se uloží v předvolbách zařízení. Až bude víc témat, přibude režim „Systém“ přes `prefers-color-scheme`.

**Definice tématu = metadata + mapování:**

```json
{
  "$extensions": { "onward.theme": { "id": "onward-red-light", "name": "Onward červené – světlé", "mode": "light",
                                     "extends": ["primitives.json", "base.json"] } },
  "color": {
    "bg":      { "canvas":  { "$type": "color", "$value": "{color.neutral.50}" },
                 "surface": { "$type": "color", "$value": "{color.neutral.0}" },
                 "selected":{ "$type": "color", "$value": "{color.red.50}" } },
    "text":    { "default": { "$type": "color", "$value": "{color.neutral.900}" },
                 "muted":   { "$type": "color", "$value": "{color.neutral.500}" } },
    "primary": { "default": { "$type": "color", "$value": "{color.red.600}" },
                 "hover":   { "$type": "color", "$value": "{color.red.700}" } },
    "danger":  { "default": { "$type": "color", "$value": "{color.red.700}" } }
  },
  "shadow": { "sm": { "$type": "shadow", "$value": "0 1px 2px rgba(27,23,23,.06)" } }
}
```

(výňatek; úplné definice jsou `tokens/themes/onward-red-light.json` a `onward-red-dark.json`)

### 7.2 Postup přidání tématu

1. Zkopírovat existující téma stejného režimu (světlé / tmavé), změnit `id` a `name`.
2. Pro jinou barvu akcentu přidat do `primitives.json` novou škálu (např. `blue.50–950`) a přemapovat jen akcentové tokeny: `primary.*`, `text.accent`, `bg.selected`, `focus.ring`. Tokeny `danger`, `warning` a `success` zůstanou, takže v ne-červeném tématu se chyba od akcentu oddělí sama.
3. Ověřit `contrast-pairs.json` (automatická kontrola při sestavení). Téma, které neprojde, se nenačte.
4. Vizuálně projít náhled všech obrazovek. Žádná komponenta se neupravuje.

### 7.3 Důkaz konceptu: Onward červené – tmavé

Druhé téma vzniklo **jen** novým mapováním 34 sémantických tokenů a 3 stínů. Komponenty ani HTML se nezměnily. I fajfka checkboxu bere barvu z `text-on-primary`, takže v tmavém tématu je tmavá bez zásahu do komponenty. Klíčové rozdíly:

| Token | Světlé | Tmavé | Důvod |
|---|---|---|---|
| `color-primary` | red-600 + bílý text | red-400 + tmavý text | Bílá na red-400 má jen 3,0 : 1. Tmavý text na red-400 má 6,3 : 1. |
| `color-bg-selected` | red-50 | red-950 `#2E1515` | desaturovaná, aby vybraný řádek „nekřičel“ |
| `color-text-muted` | neutral-500 | neutral-400 | kontrast meta údajů ≥ 5,9 : 1 i na hoveru |
| `color-border-strong` | neutral-500 | neutral-400 | obrys checkboxu ≥ 5,9 : 1 i na hoveru a výběru (neutral-500 by měl jen 2,6 : 1) |
| `color-bg-scrim` | overlay.light (45 %) | overlay.dark (65 %) | dialog musí na tmavém pozadí oddělit víc |
| stíny | jemné | tmavší + obrys `{color.neutral.800}` | na tmavém pozadí stín sám nestačí k oddělení vrstev |

| Projekt (desktop) | Detail úkolu (desktop) |
|---|---|
| ![](preview/screens/red-dark-s2.png) | ![](preview/screens/red-dark-s3.png) |

| Mobil S2 | Mobil S3 | Design systém |
|---|---|---|
| ![](preview/screens/red-dark-m2.png) | ![](preview/screens/red-dark-m3.png) | ![](preview/screens/red-dark-sheet.png) |

## 8. Předpoklady a otevřené otázky

### Předpoklady (rozhodnuto týmem)

1. Dokončení rodiče dokončí i otevřené potomky a znovuotevření potomka znovu otevře předky. Zadání určuje jen opačný směr, tohle udržuje invariant „hotový rodič = hotový podstrom“.
2. Ukazatel `n/m` počítá jen přímé potomky.
3. Dokončené úkoly zůstávají ve svém oddílu (sbalené). Zvláštní oddíl „Hotovo“ MVP nezavádí: sbírat dokončené úkoly je úkol stavu, ne oddílu. Automatický přesun do oddílu je v roadmapě.
4. Archivovat jde v MVP jen projekt.
5. Nový projekt vznikne s jedním oddílem „Úkoly“. Šablony oddílů jsou v roadmapě.
6. Termín je datum bez času. Relativní formát „Dnes / Zítra / Po 18. 11.“, starší a vzdálenější termíny jako „12. 11.“.
7. Dlouhé názvy se v seznamu zalamují (max. 2 řádky, pak výpustka), v detailu celé.
8. Data žijí lokálně v prohlížeči. Jak přesně, rozhodne vývoj (backend je mimo rozsah). Ztráta dat při vymazání prohlížeče je známé riziko MVP, řeší ho export v příští verzi.
9. Písmo Inter bude součástí aplikace (self-hosted), ne načítané z CDN.
10. Tmavé téma je navržené, ale do MVP nepatří. Vyjde v příští verzi spolu s přepínačem.

### Otevřené otázky (nebrzdí start vývoje)

1. Má „Po termínu“ zvýraznit i kartu projektu v S1 a počet v navigaci, nebo jen řádek úkolu?
2. Mají se pořadí projektů a stav sbalení oddílů sdílet mezi zařízeními? Dnes je to lokální stav, se synchronizací se to změní.
3. Má být export / import (záloha) součástí MVP vzhledem k riziku ztráty lokálních dat?

---

## Příloha A · Revize (kritik) a zapracování

Reviewer zkontroloval dokument, náhled, tokeny a snímky. Kontrasty přepočítal z JSON. Vrátil 15 připomínek, všechny jsou zapracované.

| # | Závažnost | Připomínka | Zapracování |
|---|---|---|---|
| 1 | vysoká | `Tab` na řádku zanořuje, takže z něj nejde odejít klávesnicí (WCAG 2.1.1/2.1.2). Desktop neměl myší cestu k zanoření. | Zanoření je `Ctrl+]` / `Ctrl+[` a v menu řádku ⋯. `Tab` zanořuje jen při psaní názvu nového řádku. Seznam je jedna zastávka Tabu s roving tabindexem (3.2, 4.3). |
| 2 | vysoká | Jednoklávesové zkratky nejdou vypnout (WCAG 2.1.4). | Přepínač v D4. D4 je dostupný i z menu (4.1, 4.3). |
| 3 | vysoká | Fajfka checkboxu byla natvrdo v SVG, tmavé téma ji přepisovalo v komponentě. Scrim bez tokenu, `var()` v JSON stínu, chyběl `easing`. | Fajfka je maska v `text-on-primary`. Nový token `bg-scrim`, DTCG reference ve stínu, `easing.standard` v `base.json` a 5.5. |
| 4 | střední | Rozporný ARIA model, chyběl vizuál fokusu řádku, `aria-label` u checkboxů a na `<span>`. | Model `tree` / `treeitem` po oddílech, fokusový prstenec řádku (DS), `aria-label` u všech checkboxů, `.sr-only` místo `aria-label` u štítků. |
| 5 | střední | Kontrakt vynechával použité páry. Tmavý obrys checkboxu na hoveru 2,6 : 1. Chybné zdůvodnění v 7.3. | Tmavé `border-strong` = neutral-400. Do kontraktu přibylo 11 párů (celkem 43, vše ✔). Zdůvodnění 7.3 opraveno. |
| 6 | střední | Okraje polí 1,5 : 1 (WCAG 1.4.11). | Nový token `border-input` (světlé neutral-450 ≥ 3,7 : 1, tmavé neutral-450 ≥ 4,4 : 1) pro pole, hledání a segmentový přepínač. |
| 7 | střední | Libovolné zanoření nebylo dotažené (hloubka > 3, mobil, drobečky). | Pravidla v 5.4. Mobilní odsazení odstraněno, mobil S2 jen nejvyšší úroveň. |
| 8 | střední | Mobil: odkud menu, dvojí význam dlouhého stisku, výška „Dokončené (n)“. | Dlouhý stisk bez pohybu = menu, s pohybem = tažení. Totéž menu pod ⋯ v S3. „Dokončené (n)“ 44 px. |
| 9 | střední | Úchyt a šipka sdílely slot, úkoly s potomky neměly šipku. | Dva sloty: úchyt v levém okraji, šipka u každého úkolu s potomky. Mockupy S2, S3 a DS překresleny. |
| 10 | střední | Chybělo pravidlo pro hotové pod-úkoly. | Hotový pod-úkol zůstává na místě, přeškrtnutý (3.2). |
| 11 | střední | Nejasné vracení po zavření toastu. | `Ctrl+Z` platí do další změny dat. Princip 5 přeformulován. |
| 12 | střední | „Zítra“ bylo červené vedle `!!!` Vysoká. | „Zítra“ je neutrální, akcent má jen „Dnes“ (5.1, mockupy). |
| 13 | střední | Čísla v ukázkových datech nesouhlasila (D2, navigace, S3). | Pravidlo počítání (3.2). Data sjednocena: 3 + 2 + 4 = 9, D2 „2 úkoly a 4 pod-úkoly“, S3 vykreslen ze stejného stavu jako S2. |
| 14 | střední | Oddíl „Hotovo“, šablony a „Skrýt dokončené“ přesahují základ. | D1 = jen název, šablony a „Skrýt dokončené“ přesunuty do roadmapy, oddíl „Hotovo“ v mockupech přejmenován na „Později“. |
| 15 | nízká | „Čtyřúrovňová“ odporuje libovolnému zanoření, principy byly dvakrát, „do dvou interakcí“ MVP nesplňuje. | Formulace opravena. „Proč Onward existuje“ přesunuto do kap. 2. Limit zvýšen na tři interakce. |

Reviewer doporučil neměnit tokenovou architekturu, dvojí kódování priority a „Po termínu“, chování `✓ 3/3` ani délku kap. 1. Zůstaly beze změny.

## Příloha B · Soubory

| Cesta | Obsah |
|---|---|
| `ONWARD-VIZE.md` | tento dokument |
| `preview/onward-preview.html` | statický vizuální náhled (design systém, S1–S3 desktop i mobil, stavy) s přepínačem témat. Kotva `#onward-red-dark` otevře tmavé téma. |
| `preview/screens/*.png` | snímky náhledu (světlé `red-light-*`, tmavé `red-dark-*`) |
| `tokens/primitives.json`, `tokens/base.json` | primitivní a netbarevné tokeny (DTCG) |
| `tokens/themes/onward-red-light.json`, `onward-red-dark.json` | definice témat |
| `tokens/contrast-pairs.json` | kontrastní kontrakt pro každé téma |
