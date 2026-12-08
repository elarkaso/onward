# Onward — report z implementace N24–N30

Verze 1.0 · 8. 12. 2026 · navazuje na [`NICE-TO-HAVES.md`](../NICE-TO-HAVES.md) (v1.15)

| Položka | Chování | Co ověřuje regrese |
|---|---|---|
| **N24** Hledání: jen otevřené | Pod polem hledání je volba „Jen otevřené“. Uloží se do URL (`/hledat?q=…&open=1`) i do klíče dotazu. Server ji zahrne do dotazu: platí pro počty, `total` i výběr nejlepších výsledků, ne až pro zobrazenou stránku. Paleta hledá dál ve všech úkolech. | 60 hotových shod v názvu nepřebije jedinou otevřenou shodu v poznámce. Filtr se zachová po otevření detailu a návratu zpět. Neplatná hodnota `open` vrátí 400. |
| **N25** Přejmenování v řádku | `F2` nebo „Přejmenovat“ v nabídce řádku nahradí název polem, v seznamu i na nástěnce. Enter uloží, Esc zruší a obojí vrátí fokus na řádek. Odchod z pole uloží. Prázdný nebo nezměněný název se neodešle. Ukládá se přes `task.update`, takže funguje i offline. | Enter, Esc, prázdný název, návrat fokusu, uložení bez sítě a odeslání po připojení, nabídka řádku, archiv. |
| **N26** Zkratky priority a termínu | Na řádku s fokusem nastaví `1` / `2` / `3` prioritu vysokou / střední / nízkou a `0` ji odebere. `D` otevře nabídku rychlých termínů ukotvenou na řádku: stejný `DueMenu` jako v přehledech (Dnes, Zítra, Za týden, Bez termínu). Klávesy vypíná přepínač jednoklávesových zkratek (WCAG 2.1.4), s ostatními zkratkami nekolidují a v archivu nic nedělají. Stejná priorita se znovu neodešle. | Správné tělo `task.update`, toast se „Zpět“, vypnuté jednoklávesové zkratky a archivovaný projekt. |
| **N27** Pohled „Bez termínu“ | Nový pohled `/bez-terminu` s položkou v navigaci a v paletě `Ctrl+K`. Ukazuje otevřené úkoly všech úrovní bez termínu z aktivních projektů mimo archivované oddíly, seskupené po projektech. Termín jde nastavit přímo z řádku; úkol pak z pohledu zmizí (i offline). API `GET /api/views/no-due` používá index `{ownerId, done, due}` a stejný limit 500 jako ostatní pohledy. | Jen otevřené, bez archivovaného projektu i oddílu, izolace vlastníků, kontext a `n/m`. |
| **N28** Jazyk na přihlášení | Přihlášení i registrace mají dole v kartě přepínač „Jazyk / Language“. Volba jde do stejného úložiště zařízení jako po přihlášení, takže platí i v aplikaci. | Změna `lang` na `<html>`, kontrola axe přihlášení a registrace v obou jazycích, zachování volby po obnovení stránky. |
| **N29** Duplikace úkolu | Nový příkaz `task.duplicate` (`POST /api/tasks/:id/duplicate`) zkopíruje úkol s celým podstromem hned za originál. Kopie má nová id, stejný název, prioritu, termín, poznámku a pořadí potomků. Všechny kopie jsou nehotové; pod hotovým rodičem kopie rodiče znovu otevře (I4). Nabízí ho nabídka řádku a paleta, pro řádek s fokusem nebo otevřený detail. Funguje i offline. Kontrolují se kvóty (TS6), archivovaný projekt a archivovaný oddíl. Jeden příkaz je jedno „Zpět“. | Pořadí, nová id, `done=false`, I4 a „Zpět“ v doméně. Kvóta `tasksPerProject` před zápisem, 409 v archivu a izolace vlastníků v API. Shoda serveru s doménou v kontraktu a v TS14. |
| **N30** Archivovaný oddíl v UI | V dialogu archivovaných oddílů jde zobrazit úkoly oddílu jako strom jen pro čtení. Strom má stejnou sémantiku jako aktivní oddíl: `tree` pojmenovaný oddílem, úrovně, rozbalení a jedna zastávka Tab. Ovládá se šipkami, Home/End a Enter, který otevře detail jen pro čtení. Archivovaný oddíl jde smazat do koše s potvrzením a „Zpět“. V archivovaném projektu se obnovení ani smazání nenabízí. | Zakázané checkboxy, ovládání klávesnicí, potvrzení smazání. Obnova z koše vrátí oddíl stále archivovaný a jeho úkoly stále jen pro čtení (409 `SECTION_ARCHIVED`). Kontrola axe stromu. |

Pro nasazení není potřeba migrace databáze ani změna konfigurace. Přibyly trasy `GET /api/views/no-due` a `POST /api/tasks/:id/duplicate`, parametr `open` u `GET /api/search` a cesta aplikace `/bez-terminu`.

## Poznámky

- **N29, id kopií:** sestavuje je klient (`duplicateInput`) jako mapu „id originálu → id kopie“. Optimistická změna a server proto vytvoří stejná id. Potomek, který přibyl na jiném zařízení až po sestavení vstupu (typicky offline), se nezkopíruje. Kopíruje se to, co uživatel viděl. Id, které už existuje, příkaz odmítne (`VALIDATION`). Jedna kopie má nejvýš 5 000 úkolů (`MAX_DUPLICATE_TASKS`, stejně jako kvóta úkolů v projektu).
- **Nabídka řádku:** nabídka ukotvená na řádku (`AnchoredMenu`) se po výběru položky nezavírala, protože mimo `MenuTrigger` nedostala `onClose`. Nově se zavře. Týká se to i dříve existujících položek (Zanořit, Vynořit, Přesunout do…, Smazat).
- **N27, pořadí:** úkoly jsou seřazené po projektech a oddílech. Uvnitř oddílu rozhoduje pořadí úkolu stejně jako v pohledech Dnes a Nadcházející; rodič a pod-úkol proto nemusí stát přímo pod sebou.
- `ArchivedSectionsDialog` je nově samostatná komponenta (dřív část `ProjectDialogs.jsx`).

## Ověření

- Doména: 305 testů ve 12 souborech, nově `duplicate.test.js` a případy `task.duplicate` v TS14 (`reads.test.js`).
- API s MongoDB: 61 testů v 7 souborech (kontrakt, duplikace, pohledy a hledání, koš, stav příkazu, příkazy, limity čtení).
- Web: 301 testů ve 36 souborech, nově `ProjectRowActions.test.jsx` (N25, N26, N29), `ArchivedSectionsDialog.test.jsx` (N30), testy přepínače jazyka na přihlášení a registraci (N28), testy hledání a pohledu „Bez termínu“ a model palety.
- Playwright: 4 nové scénáře v `n24-n30.spec.js` (desktop) a 2 v `auth-language.spec.js`, s kontrolami axe. V desktopovém a mobilním Chromiu prošlo 37 regresí: paleta, pohledy a hledání, nástěnka, hlavní toky, offline pohledy, přesun a starší nice-to-haves.
- `npm run typecheck`, `eslint .` a `prettier --check` změněných souborů bez chyb.
