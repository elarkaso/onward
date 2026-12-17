# Onward — business model klíčových toků a technologický stack

Verze 1.0 · 2. 12. 2026 · stav: návrh pro vývoj · navazuje na `ONWARD-VIZE.md` (v1.0)

Vstupní rozhodnutí zadavatele:

- frontend v JSX, čistý JavaScript (bez TypeScriptu),
- backend s databází MongoDB v Docker kontejneru.

„Business model“ zde znamená **doménový model**: entity, jejich pravidla (invarianty) a příkazy, které realizují klíčové toky z kap. 4.2 vize. Obchodní model (monetizace) osobního nástroje není předmětem dokumentu.

### Dopad na vizi

| Místo ve vizi | Dosud | Nově |
|---|---|---|
| Předpoklad 8 | data lokálně v prohlížeči, backend mimo rozsah | data na serveru v MongoDB. Riziko ztráty dat po vymazání prohlížeče odpadá, nahrazuje ho záloha DB (kap. 6.3). |
| Roadmapa · Infrastruktura | účty, synchronizace, backend a databáze | backend a DB jsou v MVP. Účet je jeden (autor). Synchronizace mezi zařízeními vzniká sama, protože data jsou na serveru. Offline režim zůstává v roadmapě. |
| Otevřená otázka 2 | pořadí projektů a sbalení oddílů lokálně | návrh: ukládat na serveru (sdíleno mezi zařízeními). Lokálně zůstává jen vypínač jednoklávesových zkratek a později téma. |
| Otevřená otázka 3 | export jako záloha | zálohu řeší denní `mongodump`. Export / import JSON zůstává v roadmapě jako uživatelská funkce. |
| Měřítko „přidání ≤ 3 s“ | lokální zápis | síť nesmí zdržet UI, proto optimistické aktualizace (kap. 5.2) |

## 1. Architektura v kostce

```mermaid
flowchart LR
  subgraph browser["Prohlížeč"]
    UI["React (JSX)<br/>komponenty + tokeny"] --> Q["TanStack Query<br/>cache + optimistické mutace"]
    Q --> DC["@onward/domain<br/>pravidla (čisté JS)"]
  end
  Q -->|"HTTPS · JSON · cookie"| C["Caddy<br/>statika + reverse proxy"]
  subgraph compose["Docker Compose"]
    C -->|"/api"| A["API · Fastify (Node.js)"]
    A --> DS["@onward/domain<br/>stejná pravidla"]
    A -->|"transakce"| M[("MongoDB<br/>replica set rs0")]
    B["backup<br/>mongodump denně"] --> M
  end
```

Hlavní myšlenka: **příkaz = čistá funkce `(stav projektu, vstup, čas) → změny`** v balíčku `@onward/domain`. Stejný kód běží na klientu (okamžitá optimistická odezva) i na serveru (autoritativní zápis v transakci). Pravidla hierarchie z kap. 3.2 vize jsou tak napsaná jen jednou. To je hlavní přínos JavaScriptu na obou stranách.

## 2. Business (doménový) model

### 2.1 Slovník

| Pojem | Význam |
|---|---|
| Vlastník | přihlášený uživatel. V MVP jediný (autor). |
| Projekt | kontejner oddílů. Stav aktivní nebo archivovaný. |
| Oddíl | uspořádaná skupina úkolů uvnitř projektu |
| Úkol | každý uzel stromu. Úkol nejvyšší úrovně má rodiče oddíl, pod-úkol má rodiče úkol. Jde o jednu entitu se stejnými atributy. |
| Podstrom | úkol se všemi potomky. Přesouvá se a maže vždy celý. |
| Pořadí (rank) | řetězcový klíč mezi sourozenci (fractional indexing). Přesun mění jen klíč přesouvaného uzlu, sourozenci se nepřečíslují. |
| Operace | zaznamenaná datová změna s před-obrazem dotčených dokumentů. Podklad pro „Zpět“. |
| Revize projektu | čítač změn projektu. Serializuje souběžné zápisy z více zařízení. |

### 2.2 Entity

```mermaid
classDiagram
  direction LR
  class User {
    id
    email
    passwordHash
  }
  class Project {
    id
    name
    rank
    status
    archivedAt
    rev
  }
  class Section {
    id
    name
    rank
    collapsed
  }
  class Task {
    id
    parentId
    rank
    title
    done
    doneAt
    priority
    due
    note
  }
  class Operation {
    id
    type
    at
    before
    undoneAt
  }
  User "1" --> "*" Project : vlastní
  Project "1" *-- "1..*" Section
  Section "1" *-- "*" Task : celý strom
  Task "0..1" o-- "*" Task : pod-úkoly
  User "1" --> "*" Operation
```

Všechny entity mají navíc `createdAt` a `updatedAt`.

| Entita | Atribut | Obor hodnot | Pravidlo |
|---|---|---|---|
| Projekt | `name` | text 1–200 znaků, 1 řádek | ořízne se, prázdný se neuloží |
| | `status` | `active` / `archived` | archivovaný je jen pro čtení (I5) |
| | `rank` | řetězec | ruční pořadí v navigaci |
| Oddíl | `name` | text 1–200 znaků | jako projekt |
| | `collapsed` | bool | předvolba zobrazení, ne datová změna (nepřeruší „Zpět“) |
| Úkol | `title` | text 1–500 znaků, 1 řádek | jediné povinné pole |
| | `priority` | `none` / `low` / `medium` / `high` | výchozí `none` |
| | `due` | datum `YYYY-MM-DD` nebo `null` | bez času a časové zóny. „Dnes / Zítra / Po termínu“ počítá klient v místním čase. |
| | `note` | prostý text ≤ 20 000 znaků | |
| | `done`, `doneAt` | bool, datum a čas | `doneAt` řadí skupinu „Dokončené (n)“ od nejnovějšího |
| | `rank` | řetězec | zůstává i po dokončení, proto se znovu otevřený úkol vrátí na původní místo |
| Projekt | `view` (N14) | `list` / `board` | rozvržení S2; předvolba bez operace (jako `collapsed`), chybí-li, platí `list` |
| | `doneSectionId` (N16) | id oddílu nebo `null` | oddíl pro dokončené: dokončený úkol nejvyšší úrovně se do něj přesune |
| Oddíl | `archivedAt` (N16) | datum a čas nebo `null` | archivovaný oddíl je skrytý a jen pro čtení (I10) |
| Úkol | `doneFromSectionId` (N16) | id oddílu nebo `null` | odkud úkol přišel do oddílu pro dokončené; znovu otevřený se tam vrátí |
| | `repeat` (F2) | `{ unit: day / week / month, interval, weekdays?, monthDay?, from: due / done }` nebo `null` | pravidlo opakování (I11). `weekdays` jsou dny ISO 1–7, `monthDay` den v měsíci; kratší měsíc dostane poslední den a další výskyt se vrátí na `monthDay`. |
| | `labels` (F3) | pole názvů, nejvýš 10 | štítky úkolu: jedno slovo (písmena, číslice, `_`, `-`) do 40 znaků, uložené malými písmeny v NFC, abecedně a bez duplicit. Úkol bez štítků pole nemá. Samostatná kolekce štítků není; seznam štítků účtu skládá API z úkolů. |

Délkové limity jsou návrh, vize je neurčuje.

### 2.3 Invarianty

| # | Invariant | Kde se hlídá | Porušení |
|---|---|---|---|
| I1 | Projekt má vždy aspoň jeden oddíl. Nový projekt vznikne s oddílem „Úkoly“. **Aktualizace (N15, N16):** nový projekt vznikne s oddíly ze šablony (aspoň jeden); počítají se jen aktivní oddíly. | `CreateProject` zakládá projekt i oddíly v jedné transakci. `DeleteSection` a `ArchiveSection` posledního aktivního oddílu odmítne. | 409 `LAST_SECTION` |
| I2 | Každý úkol patří do právě jednoho oddílu. Pod-úkol patří do oddílu (a projektu) svého kořene. | `MoveTask` přepíše `sectionId` a `projectId` celého podstromu. | – (nelze vyvolat) |
| I3 | Strom je acyklický a rodič leží ve stejném oddílu. | `MoveTask` odmítne cíl uvnitř vlastního podstromu. | 409 `MOVE_INTO_SELF` |
| I4 | **Hotový úkol má vždy všechny potomky hotové.** | `CompleteTask` kaskáduje dolů. `ReopenTask`, `CreateTask` pod hotovým rodičem a `MoveTask` otevřeného úkolu pod hotový kaskádují nahoru (znovu otevřou hotové předky). | – (pravidlo, ne chyba) |
| I5 | Archivovaný projekt je jen pro čtení. | Každý příkaz kromě `RestoreProject` a `DeleteProject`. Přesun platí pro zdroj i cíl. | 409 `PROJECT_ARCHIVED` |
| I6 | Název je povinný. | zod schéma na klientu i v API | 400 `VALIDATION` |
| I7 | Sourozenci mají pořadí. Dokončený úkol si pořadí drží. | doménové funkce generují `rank` | – |
| I8 | Data vidí a mění jen vlastník. | každý dotaz filtruje `ownerId` ze session | 404 (existence se neprozrazuje) |
| I9 | „Zpět“ vrací jen poslední operaci vlastníka a jen dokud po ní nenastala další datová změna. | `UndoOperation` v transakci | 409 `UNDO_STALE` |
| I10 | (N16) Archivovaný oddíl je jen pro čtení: jeho úkoly ani úkoly do něj se nemění, nejde přejmenovat ani přesunout. Ze seznamu, nástěnky, pohledů, počtů a cílů přesunu zmizí. | Příkazy úkolů (zdroj i cíl přesunu), `RenameSection`, `MoveSection`. Sbalit, smazat a obnovit ho jde. | 409 `SECTION_ARCHIVED` |
| I11 | (F2) Opakovaný úkol má termín. | `CreateTask` a `UpdateTask` odmítnou pravidlo bez termínu; odebrání termínu opakování ukončí. Import pravidlo bez termínu vynechá (JSON, CSV: upozornění `REPEAT_IGNORED`), nebo odmítne celou zálohu (JSONL). | 400 `VALIDATION` |

**Aktualizace (N16):** I4 platí beze změny i s oddílem pro dokončené. `CompleteTask` úkolu nejvyšší úrovně ho s podstromem přesune na začátek oddílu pro dokončené (jedna operace). `MoveTask` otevřeného úkolu nejvyšší úrovně do tohoto oddílu ho dokončí i s potomky, vytažení hotového úkolu ven ho znovu otevře. `ReopenTask` vrátí úkol na začátek oddílu `doneFromSectionId`, nebo prvního jiného aktivního oddílu.

**Aktualizace (F2):** `CompleteTask` otevřeného úkolu s pravidlem `repeat` úkol nedokončí. Termín posune na další výskyt (od termínu se zmeškané výskyty přeskočí, od dokončení se počítá od dne dokončení), úkol nechá otevřený na místě a znovu otevře hotové pod-úkoly. Den dokončení posílá klient (`today`, místní datum zařízení). `MoveTask` takového úkolu do oddílu pro dokončené splní výskyt stejně. I4 to neporušuje, úkol zůstává otevřený. Pravidla a výpočet jsou v `packages/domain/src/repeat.js`.

**Aktualizace (F4):** Hromadné akce `CompleteTasks`, `UpdateTasks`, `MoveTasks` a `DeleteTasks` (`packages/domain/src/commands/bulk.js`) vezmou vybrané úkoly jednoho projektu (nejvýš `MAX_BULK_TASKS` = 500) a spustí pro každý stejnou funkci jako pro jeden úkol, takže platí stejné invarianty. Dokončení, přesun a smazání jednají jen na kořenech výběru: úkol s vybraným předkem jde s ním (I2, I4). Celá skupina je jeden příkaz, jedna operace a jedno „Zpět“. Hromadné smazání je v koši jedna položka (druh `tasks`) a obnovení vrátí každý kořen na jeho místo.
**Aktualizace (F3):** `RenameLabel` a `DeleteLabel` změní štítek na všech úkolech vlastníka jednou operací (jedno „Zpět“), přejmenování na existující štítek je sloučí. Štítek je údaj účtu, ne obsah projektu, proto se mění i v archivovaných projektech a oddílech (výjimka z I5 a I10). Jedna změna smí dotknout nejvýš 5 000 úkolů (`LABEL_LIMITS.renameTasks`, jinak 403 `QUOTA_EXCEEDED` s `labelTasks`). Počet různých štítků účtu omezuje kvóta `labels` (`QUOTA_LABELS`, výchozí 1 000, Free 50).

### 2.4 Životní cyklus

```mermaid
stateDiagram-v2
  state "Otevřený" as Open
  state "Hotový" as Done
  [*] --> Open: CreateTask
  Open --> Done: CompleteTask (i otevření potomci)
  Done --> Open: ReopenTask (i hotoví předci)
  Done --> Open: potomek znovu otevřen, přidán nebo přesunut jako otevřený
  Open --> [*]: DeleteTask (celý podstrom)
  Done --> [*]: DeleteTask (celý podstrom)
```

```mermaid
stateDiagram-v2
  state "Aktivní" as Active
  state "Archivovaný (jen čtení)" as Archived
  [*] --> Active: CreateProject (+ oddíl Úkoly)
  Active --> Archived: ArchiveProject
  Archived --> Active: RestoreProject
  Active --> [*]: DeleteProject (po D2)
  Archived --> [*]: DeleteProject (po D2)
```

### 2.5 Klíčové use-casy

Kroky v UI a zpětná vazba jsou ve vizi (kap. 4.2). Tabulka popisuje, co se při nich děje s daty. Každý příkaz kromě `SetSectionCollapsed` vytvoří operaci, kterou jde vrátit (`Ctrl+Z`). Sloupec „Zpět“ říká, kde ho UI nabízí navíc.

| UC | Spouštěč (vize 4.2) | Příkaz a vstup | Doménová pravidla | Účinek na data | Zpět v UI |
|---|---|---|---|---|---|
| UC-01 Založit projekt | `P`, „+ Nový projekt“, FAB | `CreateProject {id, name}` | I6. Rank za posledním aktivním projektem. | +1 projekt, +1 oddíl „Úkoly“ (I1) | `Ctrl+Z` |
| UC-02 Přidat oddíl | „+ Oddíl“, menu projektu | `CreateSection {id, projectId, name}` | I5, I6. Na konec projektu. | +1 oddíl | `Ctrl+Z` |
| UC-03 Přidat úkol | „+ Přidat úkol“, `+`, `N`, FAB | `CreateTask {id, sectionId, parentId: null, afterId, title}` | I5, I6. `afterId = null` znamená konec oddílu. | +1 úkol | `Ctrl+Z` |
| UC-04 Přidat pod-úkol | „+ Přidat pod-úkol“ v S3, `Tab` při psaní nového řádku | `CreateTask {…, parentId}` | I3, I4: pod hotovým rodičem se znovu otevřou hotoví předci | +1 úkol, případně otevření předci | `Ctrl+Z` |
| UC-05 Dokončit | kruh, `Mezerník`, `X` | `CompleteTask {id}` | I4 dolů: dokončí i otevřené potomky. Rank zůstává. | úkol a otevření potomci: `done = true`, `doneAt = now` | toast + `Ctrl+Z` |
| UC-06 Znovu otevřít | kruh u hotového, `X` | `ReopenTask {id}` | I4 nahoru: znovu otevře hotové předky. Potomci zůstanou. | úkol a hotoví předci: `done = false`, `doneAt = null` | toast + `Ctrl+Z` |
| UC-07 Přesunout | tažení, `Alt+↑/↓`, `M` a D3, „Zanořit“ / `Ctrl+]`, „Vynořit“ / `Ctrl+[` | `MoveTask {id, sectionId, parentId, afterId}` | Jeden příkaz pro všechny formy přesunu, cíl spočítá klient pomocnou funkcí. Celý podstrom (I2). Cíl mimo podstrom (I3). Zdroj i cíl aktivní (I5). Otevřený úkol pod hotového rodiče otevře předky (I4). D3: konec cílového oddílu, `parentId = null`. Zanořit: poslední dítě předchozího sourozence. Vynořit: sourozenec hned za bývalým rodičem. | `rank` přesunutého úkolu, u změny místa i `parentId`, `sectionId` a `projectId` celého podstromu | toast + `Ctrl+Z` |
| UC-08 Upravit detail | S3: název, priorita, termín, poznámka | `UpdateTask {id, title?, priority?, due?, note?}` | I5, I6. Mění jen poslaná pole. | atributy úkolu | `Ctrl+Z` |
| UC-09 Smazat úkol | menu řádku, `Del`, lišta S3 | `DeleteTask {id}` | celý podstrom | − podstrom (před-obraz v operaci) | toast 8 s + `Ctrl+Z` |
| UC-10 Smazat oddíl | menu oddílu | `DeleteSection {id}` | I1. Neprázdný oddíl klient nejdřív potvrdí v D2 s počty. | − oddíl a jeho úkoly | prázdný: toast + `Ctrl+Z` |
| UC-11 Archivovat / obnovit / smazat projekt | menu projektu, Archiv S4 | `ArchiveProject {id}`, `RestoreProject {id}`, `DeleteProject {id}` | D2 nabízí archivaci jako bezpečnější volbu. Archivovaný projekt je jen pro čtení (I5). | stav projektu, nebo − projekt, oddíly a úkoly | `Ctrl+Z` |
| UC-12 Přejmenovat, řadit oddíly a projekty | menu, tažení hlavičky, `Alt+↑/↓` | `RenameProject`, `RenameSection`, `MoveSection {id, afterId}`, `MoveProject {id, afterId}` | I5, I6 | `name` nebo `rank` | `Ctrl+Z` |
| UC-13 Sbalit / rozbalit oddíl | šipka hlavičky, `→/←` | `SetSectionCollapsed {id, collapsed}` | předvolba, nevytváří operaci | `collapsed` | – |
| UC-14 Vrátit poslední akci | „Zpět“ v toastu, `Ctrl+Z` | `UndoOperation {opId}` | I9. Bez opakování (redo). | obnoví před-obraz dotčených dokumentů | – |
| UC-15 Přihlásit / odhlásit | přihlašovací obrazovka | `Login {email, password}`, `Logout` | omezení počtu pokusů | session cookie | – |

### 2.6 Čtecí modely (projekce)

| Pohled | Obsah | Odkud |
|---|---|---|
| S1 karta projektu, navigace | název, otevřené / hotové / všechny úkoly nejvyšší úrovně, nejbližší termín, počet po termínu, počet oddílů a pod-úkolů (pro D2) | jedna agregace přes úkoly vlastníka, seskupená po projektech |
| S4 Archiv | totéž pro archivované projekty | stejná agregace se `status = archived` |
| S2 projekt | projekt, oddíly, úkoly jako plochý seznam | jeden požadavek. Strom, počty oddílů, `n/m` a „Dokončené (n)“ skládá klient funkcemi z `@onward/domain`. |
| S3 detail | podstrom vybraného úkolu | z cache S2, bez dalšího požadavku |
| D2 počty | „Smažou se 3 oddíly a 16 úkolů“, „2 úkoly a 4 pod-úkoly“ | v S2 z cache, v S1 z karty projektu |
| D3 cíle přesunu | aktivní projekty a jejich oddíly | `GET /api/projects?include=sections` |
| F3 štítky | štítky účtu s počty otevřených (aktivní projekty a oddíly) a všech úkolů | `GET /api/labels`, agregace přes úkoly se štítky |
| F3 pohled štítku | otevřené úkoly všech úrovní se štítkem z aktivních projektů a oddílů, v pořadí projektu, oddílu a úkolu (nejvýš 500) | `GET /api/views/label?name=`, index `{ownerId, labels, done}` |

Počítací pravidla podle kap. 3.2 vize: počty u oddílů, projektů a v navigaci jsou otevřené úkoly nejvyšší úrovně. `n/m` počítá přímé potomky. Průběh „7 z 16“ je poměr hotových a všech úkolů nejvyšší úrovně. Nejbližší termín se bere ze všech otevřených úkolů projektu včetně pod-úkolů (předpoklad, vize to neupřesňuje).

### 2.7 Průběh příkazu: dokončení a Zpět

```mermaid
sequenceDiagram
  actor U as Uživatel
  participant W as Web (React + Query)
  participant A as API (Fastify)
  participant M as MongoDB
  U->>W: klik na kruh / X
  W->>W: completeTask(stav z cache) → optimistická změna
  W-->>U: přeškrtnutí, toast „Dokončeno včetně 2 pod-úkolů · Zpět“
  W->>A: POST /api/tasks/:id/complete
  A->>M: transakce: načti projekt, oddíly, úkoly
  A->>A: completeTask(stav) → změny + před-obraz
  A->>M: bulkWrite změn, ops.insert, projects.rev + 1, commit
  A-->>W: 200 {opId, rev, changes}
  W->>W: sloučí changes do cache, uloží lastOpId
  U->>W: Zpět / Ctrl+Z
  W->>A: POST /api/ops/:opId/undo
  A->>M: transakce: je opId poslední a nevrácená? → obnov před-obraz
  A-->>W: 200 {changes} nebo 409 UNDO_STALE
```

Při chybě (409, 5xx, výpadek sítě po opakování) vrátí klient cache do stavu před optimistickou změnou a ukáže toast s ikonou ⚠ a větou s řešením.

## 3. Datový model v MongoDB

### 3.1 Kolekce a rozhodnutí

| Kolekce | Obsah |
|---|---|
| `users` | účet: e-mail, hash hesla; od TS6 i `usage` (počty projektů, oddílů a úkolů, velikost poznámek pro kvóty); od F1 tarif `plan` (`free` / `paid`), `planUntil` (konec placeného tarifu) a `trialUntil` (zkušební doba nového účtu) |
| `sessions` | **TS7:** přihlášení na jednom zařízení (`userId`, prohlížeč a systém, `createdAt`, `lastSeenAt`, TTL `expiresAt` = platnost cookie). Cookie nese jen jeho id. |
| `projects` | projekty včetně `rev` |
| `sections` | oddíly (`projectId`) |
| `tasks` | úkoly všech úrovní, plochě |
| `ops` | operace s před-obrazem pro „Zpět“, automaticky mazané po 24 h (od N6 smazání po 30 dnech, koš) |

Dokument úkolu:

```json
{
  "_id": "6f1c2d3e-…",
  "ownerId": "…",
  "projectId": "…",
  "sectionId": "…",
  "parentId": null,
  "rank": "a3V",
  "title": "Koupit letenky",
  "done": false,
  "doneAt": null,
  "priority": "high",
  "due": "2026-12-05",
  "note": "",
  "createdAt": { "$date": "2026-12-02T09:14:00Z" },
  "updatedAt": { "$date": "2026-12-02T09:14:00Z" }
}
```

Dokument operace:

```json
{
  "_id": "…",
  "ownerId": "…",
  "type": "task.complete",
  "at": { "$date": "2026-12-02T09:20:00Z" },
  "projectIds": ["…"],
  "before": [
    { "c": "tasks", "_id": "…", "doc": { "…": "celý dokument před změnou" } },
    { "c": "tasks", "_id": "…", "doc": null }
  ],
  "undoneAt": null
}
```

| Rozhodnutí | Důvod |
|---|---|
| `_id` je UUID generované klientem (`crypto.randomUUID()`) | Optimistické vytvoření bez přemapování id. Nový úkol jde dokončit nebo přesunout ještě před odpovědí serveru. Opakovaný požadavek narazí na duplicitní klíč a vrátí stejný výsledek (idempotence). |
| Strom = odkaz na rodiče (`parentId`) + denormalizované `projectId` a `sectionId` u každého úkolu | Příkaz načte celý projekt jedním indexovaným dotazem a počítá v paměti. Pro osobní měřítko (stovky až nízké tisíce úkolů v projektu) je to nejjednodušší správné řešení. Při růstu nad ~5 000 úkolů v projektu se přidá pole `ancestors` (vzor „Array of Ancestors“) a dotazy na podstrom. **Aktualizace (TS14):** příkaz načte jen to, co čte (`commandReads` v doméně): úkol, jeho podstrom a předky (id z „kostry“ oddílu `{_id, parentId}`, podstrom i předci leží podle I2 a I3 ve stejném oddílu) a sourozence jen s poli pro pořadí. Pole `ancestors` tak není potřeba a data se nemění. Celý projekt čtou jen `project.delete`, export CSV a obrazovka projektu. |
| `rank` přes knihovnu `fractional-indexing` | Přesun mění jeden dokument. Klíče jsou ASCII a výchozí binární porovnání řetězců v MongoDB je řadí správně. Shodu klíčů ze dvou zařízení rozhodne `_id`. |
| `due` jako řetězec `YYYY-MM-DD` | Žádný posun přes časovou zónu, řadí se lexikograficky. |
| Fyzické mazání, před-obraz v `ops` | Dotazy nikde nefiltrují „smazané“ záznamy, takže takový filtr nejde zapomenout. „Zpět“ vloží dokumenty zpět. Koš z roadmapy znamená delší TTL operací a obrazovku nad nimi. **Aktualizace (TS13):** smazání nese popis položky koše (`ops.trash`: druh, název, počty, projekt, oddíl) a seznam koše před-obraz nečte. Před-obraz nad 8 MiB se rozdělí do kolekce `opChunks` (části po 4 MiB, `_id` = `<opId>:<n>`, TTL o hodinu delší než operace), takže smazání velkého projektu nenarazí na limit dokumentu 16 MiB. |
| Obecný před-obraz místo inverzních příkazů | Jeden mechanismus „Zpět“ pro všechny příkazy: `doc` se vrátí přes `replaceOne(…, {upsert: true})`, `doc: null` (dokument operace vytvořila) přes `deleteOne`. |
| `projects.rev + 1` v každé zapisující transakci | Dvě souběžné změny téhož projektu (desktop a mobil) kolidují na jednom dokumentu a MongoDB jednu transakci zopakuje (`withTransaction`) nad čerstvým stavem. Bez toho by například přidání pod-úkolu na mobilu a dokončení rodiče na desktopu mohly porušit I4 (write skew). |

### 3.2 Indexy

| Kolekce | Index | Slouží |
|---|---|---|
| `users` | `{email: 1}` unique | přihlášení |
| `projects` | `{ownerId: 1, status: 1, rank: 1}` | S1, S4, navigace |
| `sections` | `{projectId: 1, rank: 1}` | S2 |
| `tasks` | `{ownerId: 1, projectId: 1}` | načtení projektu (S2 i každý příkaz), agregace pro S1 |
| `ops` | `{ownerId: 1, at: -1}` | „je to poslední operace?“ (I9) |
| `ops` | `{at: 1}`, `expireAfterSeconds: 86400` | automatický úklid operací po 24 h |

> **Aktualizace:** pro I9 slouží index `{ownerId: 1, seq: -1}` (plán, O3). Od N6 řídí úklid `ops` TTL index `{expiresAt: 1}`: smazání 30 dní kvůli koši, ostatní operace 24 h. Přibyly indexy `tasks {ownerId, done, due}` a `{ownerId, parentId}` (N4), `ops {ownerId, type, at}` (N6) a `sessions {userId, lastSeenAt}` s TTL indexem `{expiresAt: 1}` (TS7). TS13 přidal TTL index `opChunks {expiresAt: 1}`, TS14 `tasks {ownerId, sectionId, parentId}` (sourozenci, kostra a úkoly oddílu bez celého projektu). F3 přidal multikey index `tasks {ownerId, labels, done}` (pohled štítku, `distinct` štítků pro kvótu, úkoly štítku pro přejmenování).

Indexy zakládá API při startu (`createIndexes` je idempotentní). Tvar dokumentů hlídá zod na vstupu API, jiná cesta zápisu do DB není. **Aktualizace (TS19):** před indexy API spustí migrace dat (`apps/api/src/db/migrations.js`): seznam v pořadí, každá s trvalým `id` a záznamem v kolekci `migrations` (`appliedAt`, `durationMs`), takže proběhne jen jednou. Migrace musí být idempotentní. Ručně `npm run migrate -w apps/api` (`--status` jen vypíše stav).

### 3.3 Proč MongoDB sedí a kde dát pozor

| | |
|---|---|
| ✔ | Dokument odpovídá entitě. Projekt se načte třemi dotazy bez joinů. |
| ✔ | Atributy z roadmapy (štítky, opakování, připomínky) se přidají bez migrace schématu. |
| ⚠ | Transakce vyžadují replica set. V Dockeru běží single-node replica set `rs0` (kap. 6.2). |
| ⚠ | Chybí cizí klíče. Referenční integritu (I1–I3) drží výhradně doménová vrstva, proto API nabízí jen příkazy a žádný obecný PATCH dokumentu. |

## 4. Backend

### 4.1 Doporučený stack

| Vrstva | Volba | Proč | Zvažované alternativy |
|---|---|---|---|
| Běhové prostředí | Node.js LTS (≥ 24), ESM, bez build kroku | stejný jazyk jako FE a sdílený `@onward/domain`. `node --watch` a `--env-file` jsou vestavěné. | Bun, Deno (menší provozní zkušenost s ovladačem MongoDB) |
| HTTP framework | Fastify 5 | rychlý, oficiální pluginy (cookie, session, helmet, rate-limit), validace schématy, logování přes pino | Express 5 (validaci, chyby a strukturu je třeba skládat ručně), Hono (lehký, slabší ekosystém kolem sessions), NestJS (TS-first a dekorátory, v čistém JS proti srsti) |
| Validace | zod v `@onward/domain`, napojený přes `fastify-type-provider-zod` (funguje i v JS) | jedno schéma pro formuláře FE i vstup API | JSON Schema + ajv (vestavěné ve Fastify, ale druhá kopie pro FE) |
| Přístup k DB | oficiální ovladač `mongodb` | transakce, `bulkWrite` a agregace napřímo. Pravidla žijí v doméně, ODM by je duplikoval. | Mongoose (schémata a middleware jsou druhé místo pro pravidla) |
| Pořadí | `fractional-indexing` | viz 3.1 | celočíselné pozice (přesun přečísluje sourozence) |
| Autentizace | jeden účet: e-mail + heslo (`@node-rs/argon2`), šifrovaná session cookie (`@fastify/secure-session`, HttpOnly, Secure, SameSite=Strict), `@fastify/rate-limit` na přihlášení | MVP má jednoho uživatele. `ownerId` je ve všech dokumentech od začátku, takže víc účtů (roadmapa) nepotřebuje migraci. Stejný původ (Caddy) a SameSite=Strict pokrývají CSRF. **Aktualizace (TS6, TS7, TS9):** přihlášení je záznam v kolekci `sessions` a cookie nese jen jeho id (odhlášení a odvolání jednoho zařízení platí hned); všechny limity počítá vlastní počítadlo v paměti (`http/attempts.js`, IPv6 po sítích /64) místo `@fastify/rate-limit`; změnové požadavky navíc kontroluje `Sec-Fetch-Site` / `Origin` a API přijímá jen tělo `application/json`. | OIDC (zbytečné pro jednoho uživatele), magic link (potřebuje odesílání e-mailů) |
| Testy | Vitest + Testcontainers (`@testcontainers/mongodb`, skutečný MongoDB s replica setem) | testují se i transakce a souběh | mongodb-memory-server |
| Kvalita | ESLint (flat config) + Prettier, typy v JSDoc | | |

### 4.2 Vzor příkazu

Doménová funkce je čistá: nesahá na DB, DOM ani hodiny (čas dostane parametrem), takže dává na klientu i serveru stejný výsledek.

```js
// packages/domain/src/commands/complete-task.js
import { descendantIds } from '../tree.js';
import { DomainError } from '../errors.js';

/**
 * Dokončí úkol a všechny jeho otevřené potomky (invariant I4).
 * @param {import('../tree.js').ProjectState} state
 * @param {{ taskId: string }} input
 * @param {Date} now
 * @returns {import('../tree.js').Changes}
 */
export function completeTask(state, { taskId }, now) {
  if (!state.tasks.has(taskId)) throw new DomainError('NOT_FOUND');
  const upsert = [taskId, ...descendantIds(state, taskId)]
    .map((id) => state.tasks.get(id))
    .filter((task) => !task.done)
    .map((task) => ({ ...task, done: true, doneAt: now, updatedAt: now }));
  return { tasks: { upsert, remove: [] } };
}
```

Server ji obalí jedním obecným během (náčrt):

```js
// apps/api/src/db/project-tx.js
export async function runProjectCommand(ctx, type, command, input) {
  return ctx.mongo.withSession((session) =>
    session.withTransaction(async () => {
      const state = await loadProjectState(ctx, input, session); // projekt(y), oddíly, úkoly; filtr ownerId (I8)
      assertActive(state);                                        // I5
      const changes = command(state, input, new Date());
      const before = beforeImage(state, changes);                 // dotčené dokumenty ve stavu před změnou
      await applyChanges(ctx.db, changes, session);               // bulkWrite po kolekcích
      const rev = await bumpRevisions(ctx.db, state, session);    // serializace souběžných zápisů
      const opId = await recordOperation(ctx, type, before, session);
      return { opId, rev, changes };
    }),
  );
}
```

`MoveTask` mezi projekty načte oba projekty a zvýší revizi u obou.

**Aktualizace (TS14):** stav načítá `loadCommandState` (`apps/api/src/db/project-state.js`) jen v rozsahu, který příkaz popisuje v `commandReads` (`packages/domain/src/commands/reads.js`). Kvótu úkolů v projektu počítá databáze po zápisu ve stejné transakci. Sourozenci načtení jen kvůli pořadí se nesmí změnit ani smazat (`assertLoadedFully`). Že výsledek příkazu nad částí projektu odpovídá výsledku nad celým projektem, ověřují testy `packages/domain/test/reads.test.js` a `apps/api/test/command-state.test.js`.

### 4.3 API

Příkazy místo obecného CRUD: změna `parentId` přes PATCH by obešla invarianty I2–I4.

| Příkaz / dotaz | Metoda a cesta | Tělo |
|---|---|---|
| přihlášení | `POST /api/auth/login`, `POST /api/auth/logout`, `GET /api/auth/me` | `{email, password}` |
| S1, S4, D3 | `GET /api/projects?status=active` (nebo `archived`), volitelně `&include=sections` | – |
| S2 | `GET /api/projects/:id` | → `{project, sections, tasks}` |
| `CreateProject` | `POST /api/projects` | `{id, name, sections: [{id, name}], view?, doneSectionId?}` (N15; starší klienti `{id, sectionId, sectionName?}`) |
| `RenameProject`, `SetProjectView` (N14) | `PATCH /api/projects/:id` | `{name}` nebo `{view}` |
| `SetDoneSection` (N16) | `PUT /api/projects/:id/done-section` | `{sectionId}` (`null` = žádný) |
| `MoveProject` | `POST /api/projects/:id/move` | `{afterId}` |
| `ArchiveProject`, `RestoreProject` | `POST /api/projects/:id/archive`, `…/restore` | – |
| `DeleteProject` | `DELETE /api/projects/:id` | – |
| `CreateSection` | `POST /api/projects/:id/sections` | `{id, name}` |
| `RenameSection`, `SetSectionCollapsed` | `PATCH /api/sections/:id` | `{name}` nebo `{collapsed}` |
| `MoveSection` | `POST /api/sections/:id/move` | `{afterId}` |
| `DeleteSection` | `DELETE /api/sections/:id` | – |
| `ArchiveSection`, `RestoreSection` (N16) | `POST /api/sections/:id/archive`, `…/restore` | – |
| `CreateTask` | `POST /api/tasks` | `{id, sectionId, parentId, afterId, title, priority?, due?, note?, repeat?, labels?}` |
| `UpdateTask` | `PATCH /api/tasks/:id` | `{title?, priority?, due?, note?, repeat?, labels?}` |
| `CompleteTask`, `ReopenTask` | `POST /api/tasks/:id/complete`, `…/reopen` | – |
| `MoveTask` | `POST /api/tasks/:id/move` | `{sectionId, parentId, afterId}` |
| `DeleteTask` | `DELETE /api/tasks/:id` | – |
| `DuplicateTask` (N29) | `POST /api/tasks/:id/duplicate` | `{ids: {idOriginálu: idKopie}}` pro úkol a každého potomka |
| `CompleteTasks`, `UpdateTasks`, `MoveTasks`, `DeleteTasks` (F4) | `POST /api/tasks/bulk/complete`, `…/update`, `…/move`, `…/delete` | `{ids}`, u úpravy `priority?`, `due?`, u přesunu `sectionId` |
| `RenameLabel`, `DeleteLabel` (F3) | `PATCH /api/labels/:name`, `DELETE /api/labels/:name` | `{newName}` / – |
| F3 štítky, pohled štítku | `GET /api/labels`, `GET /api/views/label?name=` | – |
| N5 hledání (N24, F3 filtry) | `GET /api/search?q=&open=1&label=&priority=&due=&today=` | `due`: `overdue` / `today` / `week` / `none`; s filtrem jde hledat i bez slov |
| `UndoOperation` | `POST /api/ops/:opId/undo` | – |
| zdraví | `GET /api/health` | ping DB |

- Odpověď zapisujícího příkazu: `{opId, rev, changes: {projects?, sections?, tasks?: {upsert: […], remove: [ids]}}}`. Klient ji sloučí do cache bez dalšího dotazu.
- Chyby: `application/problem+json` (RFC 9457) s polem `code`: `VALIDATION` (400), `UNAUTHORIZED` (401), `NOT_FOUND` (404), `PROJECT_ARCHIVED`, `LAST_SECTION`, `MOVE_INTO_SELF`, `UNDO_STALE`, `SECTION_ARCHIVED` (N16) (409). České texty skládá FE podle `code`, takže angličtina (roadmapa) nemění API.

## 5. Frontend

### 5.1 Doporučený stack

| Vrstva | Volba | Proč | Zvažované alternativy |
|---|---|---|---|
| UI knihovna | React 19, JSX v souborech `.jsx`, čistý JS | největší ekosystém pro to, co Onward potřebuje: tažení, přístupné komponenty, serverový stav | Preact (malý, ale React Aria a dnd-kit jen přes `preact/compat`, to je riziko), SolidJS (JSX a výkon, slabší ekosystém pro DnD a přístupnost), Vue / Svelte (nejsou JSX) |
| Build a vývoj | Vite + `@vitejs/plugin-react` | rychlý dev server, proxy `/api` na lokální API | Next.js, React Router framework mode (SSR a SEO aplikace za přihlášením nepotřebuje, přidávají druhý server vedle API) |
| Routing | React Router v7 (library mode) | stav v URL: `/`, `/archiv`, `/p/:projectId`, `/p/:projectId/u/:taskId`. S3 je panel nebo celá obrazovka podle šířky a systémové „Zpět“ na mobilu zavře detail. | TanStack Router (TS-first) |
| Serverový stav | TanStack Query v5 | cache, optimistické mutace s rollbackem, `scope` posílá mutace jednoho projektu v pořadí, pozastavení mutací bez sítě, obnovení dat po návratu na kartu | SWR (slabší mutace), vlastní fetch |
| UI stav | Zustand + `persist` | toast, `lastOpId`, vypínač jednoklávesových zkratek (localStorage) | React context |
| Přístupné primitivy | React Aria Components | Dialog a Modal (D1–D3), Menu (⋯ a kontextové), Popover, DatePicker pro termín v `cs-CZ`, správa fokusu. WCAG 2.2 AA bez ručního ARIA. | Radix UI (nemá DatePicker), vlastní |
| Strom úkolů | vlastní komponenta podle WAI-ARIA APG (Tree) | Vize chce `role=tree` po oddílech, ale jednu zastávku Tabu přes celý seznam a vlastní zkratky (`Alt+↑/↓` přes hranici oddílu, `Ctrl+]`). To hotové stromy nenabízejí. | RAC Tree (každý strom je samostatná zastávka Tabu) |
| Tažení | dnd-kit (core + sortable) | myš, dotyk i klávesnice. `TouchSensor` s `delay: 300` je dlouhý stisk z vize. | @atlaskit/pragmatic-drag-and-drop (nízkoúrovňový, víc vlastní práce) |
| Klávesové zkratky | tinykeys | ~1 kB. Ignorování textových polí a vypínač jednoklávesových zkratek řeší jeden obal. | react-hotkeys-hook |
| Styly | CSS Modules + CSS proměnné z tokenů | komponenty používají jen sémantické `var(--color-…)` (princip vize), bez runtime | Tailwind (utility by obcházely sémantické tokeny), CSS-in-JS (runtime) |
| Tokeny | Style Dictionary 4 (DTCG) → `tokens.css` s bloky `[data-theme]` + kontrola `contrast-pairs.json` v buildu | odpovídá kap. 7 vize. Téma, které nesplní kontrast, shodí build. | vlastní převodní skript |
| Písmo | `@fontsource-variable/inter` | self-hosted (předpoklad 9) | |
| Datum | `Intl.DateTimeFormat('cs-CZ')` + malý helper | „Dnes / Zítra / Po 18. 11.“ bez knihovny | date-fns |
| Testy | Vitest + Testing Library pro komponenty. Playwright + `@axe-core/playwright` pro toky z kap. 4.2 vize včetně klávesnice a mobilního zobrazení. | | Cypress |
| Kvalita | ESLint (react, react-hooks, jsx-a11y) + Prettier. JSDoc + `jsconfig.json` s `checkJs` jen pro napovídání v editoru, nic se nekompiluje. **Aktualizace (TS17):** typy z JSDoc kontroluje `npm run typecheck` (TypeScript `tsc --noEmit` nad `jsconfig.json` všech tří workspaců, `strict: false`) i v CI. Kód zůstává čistý JavaScript, TypeScript je jen vývojový nástroj. | | TypeScript (zadavatel nechce) |

Dlouhý stisk na mobilu: dnd-kit zahájí tažení po 300 ms. Skončí-li tažení bez pohybu, otevře se místo přesunu kontextové menu. Tím platí pravidlo vize „bez pohybu = menu, s pohybem = tažení“.

### 5.2 Datový tok a optimistické aktualizace

- Klíče cache: `['projects', status]` pro S1 a S4, `['project', id]` pro plochý stav S2.
- Mutace: v `onMutate` se nad cache spustí stejná doménová funkce jako na serveru, takže UI reaguje okamžitě. `onSuccess` sloučí `changes` ze serveru (autorita), `onError` vrátí cache a ukáže toast ⚠.
- `scope: {id: projectId}`: mutace jednoho projektu odcházejí v pořadí, ve kterém je uživatel udělal (přidat a hned dokončit).
- Bez sítě se mutace pozastaví a odešlou po obnovení spojení, dokud je stránka otevřená.
  - **Aktualizace (N7):** fronta mutací i cache se ukládají do IndexedDB, takže změny provedené offline přežijí i zavření prohlížeče. Viz `ONWARD-REPORT-N6-N7.md`.
  - **Aktualizace (TS56, TS57):** příkaz, na který server odpovídá vlastní chybou 5xx, se pošle nejvýš 5× (počet se ukládá s příkazem, platí i po obnovení stránky) a pak skončí mezi odmítnutými změnami; 502, 503 a 504 (nedostupný server) se opakují bez omezení jako výpadek sítě. Nová verze aplikace se ukazuje jako trvalá lišta s tlačítkem „Načíst“ (ne toast) a aplikace se na ni sama ptá každou hodinu.
- Strom, počty oddílů, `n/m` a „Dokončené (n)“ se počítají memoizovaně z plochého seznamu (`@onward/domain/tree`).
- `refetchOnWindowFocus`: po přechodu z mobilu na desktop jsou data čerstvá.
- `Ctrl+Z`: globální handler vezme `lastOpId` a zavolá `POST /api/ops/:opId/undo`. Při 409 `UNDO_STALE` ukáže toast „Tuto akci už nejde vrátit“.

## 6. Repozitář, Docker a provoz

### 6.1 Monorepo (npm workspaces)

```text
onward/
  package.json                # workspaces: apps/*, packages/*
  apps/
    web/                      # Vite + React (JSX)
      src/
        app/                  # router, providery, QueryClient
        api/                  # fetch klient, klíče cache, mutace
        features/
          projects/           # S1, S4, D1
          project/            # S2: oddíly, strom úkolů, řádek přidání
          task-detail/        # S3
          move-dialog/        # D3
          shortcuts/          # tinykeys, D4
          undo/               # toast, Ctrl+Z
        ui/                   # Button, Checkbox, Badge, Dialog… (React Aria + CSS Modules)
        styles/               # tokens.css (generovaný), global.css
      Dockerfile              # vite build → obraz s Caddy
    api/                      # Fastify
      src/
        server.js
        db/                   # klient, indexy, runProjectCommand
        routes/               # auth, projects, sections, tasks, ops
        read-models/          # agregace pro S1 a S4
      Dockerfile
  packages/
    domain/                   # čisté JS bez závislosti na DOM a Node
      src/                    # schemas.js, tree.js, rank.js, errors.js, commands/
  tokens/                     # stávající DTCG soubory beze změny
  scripts/build-tokens.js     # Style Dictionary + kontrola contrast-pairs.json
  compose.yaml
  compose.dev.yaml
  Caddyfile
  ops/backup/                 # TS5: image služby backup (záloha, obnova, healthcheck)
  ops/mongo/                  # TS8: vstup a healthcheck služby mongo (keyFile, uživatelé)
```

### 6.2 Docker Compose

**Aktualizace (TS1, TS4, TS5, TS6, TS8, TS10):** výpis níže je původní návrh. Platný stav je v `compose.yaml` a `Caddyfile`: služba `backup` má vlastní image `ops/backup` (šifrování, kopie mimo server, healthcheck), `api` dostává proměnné z `.env` (registrace, limity, kvóty, `BACKUP_KEEP_DAYS`), MongoDB vyžaduje přihlášení (hesla v `secrets/`, `npm run secrets`), image `mongo` je připnutý digestem a Caddy posílá bezpečnostní hlavičky (6.3) a běží pod neprivilegovaným uživatelem.

```yaml
# compose.yaml — celý stack
name: onward

services:
  mongo:
    image: mongo:8
    command: ["--replSet", "rs0", "--bind_ip_all"]
    volumes:
      - mongo-data:/data/db
    healthcheck:
      # první běh založí single-node replica set (transakce ho vyžadují)
      test: >
        mongosh --quiet --eval "try { rs.status().ok }
        catch (e) { rs.initiate({ _id: 'rs0', members: [{ _id: 0, host: 'mongo:27017' }] }).ok }"
      interval: 5s
      timeout: 10s
      start_period: 20s
      retries: 10
    restart: unless-stopped

  api:
    build: { context: ., dockerfile: apps/api/Dockerfile }
    environment:
      MONGO_URL: mongodb://mongo:27017/onward?directConnection=true
      SESSION_KEY_FILE: /run/secrets/session_key
    secrets: [session_key]
    depends_on:
      mongo: { condition: service_healthy }
    healthcheck:
      test: ["CMD", "node", "-e", "fetch('http://localhost:3000/api/health').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]
      interval: 10s
    restart: unless-stopped

  web:
    build: { context: ., dockerfile: apps/web/Dockerfile }
    environment:
      DOMAIN: ${DOMAIN:-}
    ports: ["80:80", "443:443"]
    volumes:
      - caddy-data:/data
    depends_on:
      api: { condition: service_healthy }
    restart: unless-stopped

  backup:
    image: mongo:8
    entrypoint: ["sh", "-c"]
    command:
      - |
        while true; do
          mongodump --uri="mongodb://mongo:27017/onward?directConnection=true" --gzip --archive="/backup/onward-$$(date +%F).gz"
          find /backup -name 'onward-*.gz' -mtime +14 -delete
          sleep 86400
        done
    volumes:
      - ./backup:/backup
    depends_on:
      mongo: { condition: service_healthy }
    restart: unless-stopped

secrets:
  session_key:
    file: ./secrets/session_key # vytvoří: npm run session-key

volumes:
  mongo-data:
  caddy-data:
```

```yaml
# compose.dev.yaml — vývoj: MongoDB dostupná jen z hostitele, API a Vite běží lokálně
services:
  mongo:
    ports: ["127.0.0.1:27017:27017"]
```

```text
# Caddyfile — statika SPA a /api na stejném původu (žádné CORS, cookie SameSite=Strict)
{$DOMAIN} {
	encode zstd gzip
	handle /api/* {
		reverse_proxy api:3000
	}
	handle {
		root * /srv
		try_files {path} /index.html
		file_server
	}
}
```

### 6.3 Provoz

| Téma | Řešení |
|---|---|
| Vývoj | `docker compose -f compose.yaml -f compose.dev.yaml up -d mongo`, potom `npm run dev`: Vite na 5173 s proxy `/api` a API přes `node --watch` na 3000 |
| Připojení k DB | vývoj `mongodb://localhost:27017/onward?directConnection=true`, kontejner `mongodb://mongo:27017/onward?directConnection=true`. `directConnection` obchází zjišťování členů replica setu, takže stejný set funguje z hostitele i ze sítě Compose. **Aktualizace (TS8):** adresa nese uživatele bez hesla (`mongodb://onward@…&authSource=admin`); heslo API doplní ze souboru `MONGO_PASSWORD_FILE` (ve vývoji `secrets/mongo_api_password`). |
| Produkce | Do `.env` vedle `compose.yaml` uložte `DOMAIN=onward.example.cz` (DNS musí směřovat na server). Soubory `secrets/` vytvořte přes `npm run secrets` jako neprivilegovaný uživatel; pokud `id -u` není 1000, uložte jeho číselné UID do `ONWARD_API_UID` v `.env`. Ponechte souborům práva `0600`. Spusťte `docker compose up -d --build` a zvenku ověřte `curl --fail https://onward.example.cz/api/health` bez vypnutí kontroly TLS. Web bez názvu odmítne start; `DOMAIN=localhost` je jen pro místní HTTPS. |
| Zálohy | Služba `backup` denně vytváří archiv MongoDB. `BACKUP_AGE_RECIPIENTS` zapíná šifrování pomocí age; soukromý klíč patří mimo server. Rclone (`BACKUP_RCLONE_REMOTE`, přístup v `secrets/backup.env`) odesílá jen šifrované archivy. Retence `BACKUP_KEEP_DAYS` (výchozí 14 dní) platí lokálně i vzdáleně; staré archivy maže až úspěšný běh. Zdravá služba má úspěšnou zálohu mladší než 26 h; `BACKUP_PING_URL` umožní sledování zvenku. Data smazaného účtu mohou do vypršení retence zůstat v záloze. **TS43:** `mongodump` čte kolekce postupně, archiv proto platí, jen když se databáze během čtení nezměnila (kontrola oplogu `ops/backup/snapshot.js`, stačí role `backup`). Jinak se čtení zopakuje za `BACKUP_SNAPSHOT_RETRY_DELAY` (30 s), nejvýš `BACKUP_SNAPSHOT_ATTEMPTS`krát (5); potom běh selže a další pokus přijde za `BACKUP_RETRY_INTERVAL`. Viz [Ochrana a obnova serverových záloh](#ochrana-a-obnova-serverových-záloh). |
| Bezpečnost DB | Port MongoDB se v produkci nepublikuje. Uživatel `onward` má `readWrite` jen na aktivní databázi z `ONWARD_DATABASE` (výchozí `onward`, ve vývoji má navíc `onward_e2e`); uživatel `backup` má roli `backup`. Hesla dodává `npm run secrets`; účty spravuje healthcheck MongoDB. Obnova používá `root` jen pro konkrétní běh. Klíč replica setu se odvozuje z hesla `root`; `ops/mongo/entrypoint.sh` soubor klíče před zápisem smaže, aby šel kontejner znovu nastartovat (TS21). |
| Omezení kontejnerů a časové limity (TS45) | Všechny služby v `compose.yaml` mají `read_only: true`, `cap_drop: [ALL]`, `no-new-privileges`, `mem_limit`, `pids_limit` a `tmpfs` pro `/tmp`. Výjimky (`cap_add`): `mongo` (entrypoint běží jako root: `CHOWN`, `DAC_OVERRIDE`, `FOWNER`, `SETUID`, `SETGID`; `mongod` pak běží jako `mongodb` bez capabilities), `web` (`NET_BIND_SERVICE` pro 80/443) a jednorázová `backup-permissions` (`CHOWN`). `api` a `backup` běží pod UID vlastníka `secrets/` (jen ten smí číst soubory `0600`). Paměť: `MONGO_MEM_LIMIT` (1g) a `MONGO_CACHE_GB` (0.5, `--wiredTigerCacheSizeGB`), `API_MEM_LIMIT` (768m), web 256m, backup 512m. `/tmp` API je `tmpfs` o velikosti `API_TMPFS_SIZE` (256m) pro dočasný soubor importu zálohy (`importBackup`); počítá se do paměti kontejneru a stačí na import při výchozích kvótách (~3× `QUOTA_NOTES_MB` + 64 MiB), při vyšších kvótách ji zvyšte. Po vyčerpání import skončí chybou, disk hostitele to nezaplní. Fastify (`HTTP_TIMEOUTS` v `apps/api/src/app.js`): `requestTimeout` 120 s (příjem celého požadavku, stream SSE a export se ho netýkají) a `connectionTimeout` 150 s (spojení bez provozu; Node kontroluje po 30 s). Caddy (`servers { timeouts }`): `read_header` 10 s, `read_body` 2 min (`CADDY_READ_BODY_TIMEOUT`, mění ho jen smoke test) a `idle` 2 min; `write` záměrně není nastaveno, aby nepřerušilo SSE a export. `npm run smoke` ověří vše přes `docker inspect`, procesy uvnitř kontejnerů, pomalé hlavičky a tělo požadavku přes Caddy i to, že SSE přežije limit těla. Monitor (`ops/monitor/check.sh`) bere dokončenou jednorázovou službu (`exited 0`, `restart: "no"`) jako v pořádku. `npm run secrets` nastaví `secrets/` na `0700` a soubory na `0600`. |
| Bezpečnostní hlavičky | **TS1:** Caddy posílá aplikaci CSP (jen vlastní původ, bez inline skriptů a `eval`, `frame-ancestors 'none'`), `X-Frame-Options: DENY`, `X-Content-Type-Options`, `Referrer-Policy: no-referrer` a `Cross-Origin-Opener-Policy`; HSTS jen pro skutečnou doménu (ne `localhost`), i pro `/api`. Odpovědím `/api` ostatní hlavičky nastavuje helmet. Téma a jazyk před vykreslením nastavuje `public/boot.js` (dřív inline skript), Zod ve webu běží bez JIT (`zod-config.js`). `vite preview` čte hlavičky z Caddyfile, takže E2E projekt `pwa` běží pod stejnou CSP. **TS39:** přímé API i Caddy posílají `Cache-Control: no-store` pro API; pravidla statických souborů ani IndexedDB se tím nemění. |
| Účty | Registrace v UI (`/registrace`, N11). **Aktualizace (TS4):** výchozí je `REGISTRATION=closed` v API i v compose; `REGISTRATION=open` ji otevře každému (v produkci s varováním v logu při startu), `REGISTRATION_CODE=…` ji pustí jen s kódem pozvánky (i bez `REGISTRATION=open`). Nové heslo (registrace, změna, CLI) nesmí být mezi ~46 000 nejčastějšími hesly z úniků ani e-mailem účtu (`WEAK_PASSWORD`). CLI `npm run user:create -w apps/api` zakládá účty i mění hesla (obnova zapomenutého hesla). `TRUST_PROXY` = adresy proxy před API (v compose `uniquelocal`), aby limity pokusů viděly skutečné IP. Limity pokusů: `LOGIN_RATE_LIMIT` (přihlášení za 15 min pro IP + e-mail, výchozí 10; na samotnou IP 5×; na změnu hesla a smazání účtu stejný počet na uživatele) a `REGISTER_RATE_LIMIT` (registrace za hodinu z jedné IP, výchozí 5). `COOKIE_SECURE` přepíše příznak `Secure` cookie (v compose `true`). Odvolané přihlášení (změna hesla, „Odhlásit ostatní zařízení“, smazání účtu) vrací 401 `SESSION_REVOKED` a klient smaže data uložená v zařízení (TS3). **Aktualizace (TS6, TS7):** limity podle adresy berou IPv6 po sítích /64; přihlášený uživatel má limit `USER_RATE_LIMIT` (600 požadavků za minutu) a kvóty `QUOTA_*` (1 000 projektů, 10 000 oddílů, 50 000 úkolů, 5 000 úkolů v projektu, 50 MiB poznámek; 403 `QUOTA_EXCEEDED`). Stránka Účet ukazuje přihlášená zařízení a odhlásí jednotlivé; odhlášení smaže záznam přihlášení. Klíč cookie jde rotovat (`npm run secrets -- --rotate-session-key`). Všechny proměnné popisuje `.env.example`. |
| Tarify (F1) | Účet má tarif `free` nebo `paid` (`apps/api/src/plans.js`, mapa `PLANS`). Free: 5 projektů, 100 oddílů, 1 000 úkolů, 300 úkolů v projektu, poznámky 5 MiB, koš a „Zpět“ 32 MiB, 50 štítků (F3), bez živé synchronizace (SSE) a „Nadcházející“ nejvýš na 14 dní. Paid: kvóty instance (`QUOTA_*`), které jsou stropem i pro free, a všechny funkce. API vynucuje tarif v `requireUser` (`request.plan`, `request.features`, `request.quotas`): překročení kvóty vrací `QUOTA_EXCEEDED` s `plan`, placená funkce 403 `PLAN_REQUIRED` s `feature`. Spojení SSE účtu, který tarif ztratí, ukončí kontrola hubu zprávou `plan-required`. Nový účet má free se zkušební dobou paid na 14 dní (`trialUntil`). Účty z doby před F1 dostaly migrací `f1-account-plan` paid bez konce. Tarif nastaví správce: `npm run user:plan -w apps/api -- --email … --plan paid [--until RRRR-MM-DD]`. Při přechodu na nižší tarif se nic nemaže; obsah nad limitem jde číst, upravit i smazat, jen ne rozšiřovat. Web ukazuje tarif a čerpání na stránce Účet (`GET /api/auth/plan`). |
| Logy a zdraví | pino JSON na stdout. `GET /api/health` slouží jako healthcheck kontejneru `api`. **Aktualizace (TS12):** bezpečnostní události mají vlastní řádek s polem `event` (`auth.login_failed`, `rate_limited`, `security.cross_site`, `auth.password_changed`, `auth.sessions_revoked`, `auth.account_deleted` …, `apps/api/src/http/audit.js`); e-mail jen jako pseudonym `emailHash` (HMAC). Docker logy rotuje (`json-file`, 5 × 10 MB na službu, `x-logging` v `compose.yaml`). Restarty, zastavené kontejnery a `unhealthy` hlásí `ops/monitor/check.sh` z cronu hostitele (stdout a volitelně `MONITOR_PING_URL`). |
| Audit práce s daty (TS49) | Podle `event` a `userId` lze dohledat zahájený export (`data.export`: JSON, JSONL i CSV), potvrzený import (`data.import`), smazání projektu (`project.delete`) a trvalé vyprázdnění koše nebo jedné položky (`trash.purge`). `reqId` propojuje událost s metodou, cestou a výsledným HTTP stavem; dokončený autentizovaný požadavek má `res.userId`. Zahájení exportu nedokazuje, že klient soubor celý převzal. Audit neukládá názvy, poznámky ani obsah souborů. |
| CI | GitHub Actions (`.github/workflows/ci.yml`) na push do `main` a na pull requesty. Joby: `checks` (aktuálnost `tokens.css`, ESLint, `prettier --check`, build webu), `test` (domain, API s Testcontainers a web zvlášť), `e2e` (Playwright v Chromiu nad MongoDB z `npm run db:up`, při selhání artefakt s HTML reportem a `test-results`) a `images` (build Dockerfile `api`, `web` a `backup` s cache v GHA, až po zelených `checks`, `test` a `e2e`). Z `main` se image pushnou do GHCR jako `ghcr.io/<owner>/<repo>/api`, `/web` a `/backup` s tagy `sha-<commit>` a `latest`, na PR se jen sestaví. **Aktualizace (TS10):** akce připnuté SHA, základní image digestem, `checks` spouští `npm audit --omit=dev --audit-level=high`, `images` skenuje každý image Trivy (CRITICAL/HIGH s opravou = chyba) před publikováním; aktualizace navrhuje Dependabot (`.github/dependabot.yml`: npm, actions, docker, docker-compose). **Aktualizace (TS15):** verzi Node pro CI určuje `.nvmrc` (24, stejná hlavní verze jako `node:24-alpine` v obou Dockerfile); `checks` selže, když se `.nvmrc` a `FROM node:…` rozejdou. **Aktualizace (TS16, TS17):** `checks` spouští `npm run typecheck`. Nový job `smoke` (`npm run smoke`, `scripts/smoke.sh`) sestaví image, spustí `compose.yaml` bez zálohy, založí účet přes CLI a pustí Playwright proti `https://localhost` (hlavičky a komprese z Caddy, směrování `/api`, `try_files`, TS9 a `TRUST_PROXY` za Caddy, přihlášení, start bez sítě); nakonec restartuje MongoDB (TS21). `images` publikuje až po zeleném `smoke`. **Aktualizace (TS59):** `checks` spouští `shellcheck` nad všemi `*.sh`, `hadolint` nad Dockerfile (výjimky v `.hadolint.yaml`) a `docker compose config` pro `compose.yaml` i s `compose.dev.yaml`; nástroje běží z image připnutých digestem. |

#### Ochrana a obnova serverových záloh

Adresář `./backup` má režim `0700`, archivy a rozpracované soubory `0600` i bez age.
Při aktualizaci omezte práva starých záloh hned, jako vlastník souborů nebo správce hostitele:

```sh
chmod 0700 ./backup
find ./backup -maxdepth 1 -type f \( -name 'onward-*.archive.gz' -o -name 'onward-*.archive.gz.age' -o -name '.partial-*' \) \
  -exec chmod 0600 {} +
```

Zkontrolujte i případné další kopie. Změna práv nezabezpečí data, která už někdo zkopíroval.

**Služba `backup` neběží jako root (TS45).** Běží pod UID vlastníka `secrets/` (`ONWARD_API_UID`),
protože bez capabilities (`cap_drop: [ALL]`) smí soubory `0600` číst jen vlastník. Složka záloh
(`${ONWARD_BACKUP_DIR:-./backup}`) a starší archivy, které vytvořil root, musí patřit tomuto UID.
Přechod řeší jednorázová služba `backup-permissions`, kterou Compose spustí před `backup`
(`ops/backup/prepare-dir.sh`, root jen s capability `CHOWN`, bez sítě a bez secrets, běží a končí).
Hranice důvěry: složku záloh spravuje správce hostitele. Patří-li už složka UID z `ONWARD_API_UID`,
služba nezmění nic (žádný soubor). Jinak věří jen složce, kterou vlastní root a nemá zápis pro
skupinu ani ostatní; před změnou zkontroluje obsah a povolí jen soubory přímo ve složce s jedním
odkazem (žádný hardlink na cizí soubor) jménem `onward-*.archive.gz[.age]`, `.partial-onward-*`
a `.last-success`. Cizí soubor, podsložka, symlink, hardlink, vnořený mount (i jednoho souboru)
nebo nedůvěryhodná složka znamenají chybu a nulovou změnu; `backup` pak nenastartuje, takže chyba
v `ONWARD_BACKUP_DIR` se nepřepíše na jinou složku. Změna je nerekurzivní: vlastník těchto souborů
(stejný výběr jako při kontrole, `chown -h`) a nakonec vlastník složky a režim `0700`. Při aktualizaci:

```sh
docker compose build backup
docker compose run --rm --no-deps backup-permissions   # nebo prostě `docker compose up -d`
ls -ld ./backup                                        # vlastník = uživatel z ONWARD_API_UID, 0700
```

Totéž lze udělat ručně jako správce hostitele pro stejné záznamy:
`chown UID:GID ./backup/onward-* ./backup/.last-success` a poté `chown UID:GID ./backup && chmod 0700 ./backup`.
Obnova (`docker compose run … backup restore`) běží stejně pod tímto UID: mountované soubory
(`-v ./secrets/mongo_root_password…`, klíč age) musí číst vlastník `ONWARD_API_UID`; před
`--no-deps` proto nejdřív proběhne `backup-permissions` (výše).

Obnova připraví novou databázi. Nikdy nezapisuje do používané databáze ani sama nepřepne API.
Pro zkoušku za provozu použijte nové jméno `--to-db` bez `--credentials-from`: účty nebudou
mít hesla. Pro ostrou obnovu si poznamenejte dosavadní `ONWARD_DATABASE` (bez nastavení je
`onward`), zastavte web, API a zálohu a použijte ho jako `--credentials-from`. `--from-db`
je jméno **uvnitř archivu** (bez něj se použije právě nastavená databáze). Jméno `--to-db`
musí být nové; uveďte jméno odlišné od původní databáze, např. `onward_recovered`.
Nejdřív sestavte aktuální image `backup` (`docker compose build backup`).

```sh
docker compose stop web api backup
docker compose run --rm --no-deps -T \
  -v ./secrets/mongo_root_password:/run/secrets/mongo_root_password:ro \
  -v ./onward-backup.key:/key:ro \
  -e MONGO_RESTORE_PASSWORD_FILE=/run/secrets/mongo_root_password \
  backup restore --identity /key --from-db onward --to-db onward_recovered \
  --credentials-from onward /backup/onward-DATUM.archive.gz.age
```

Bez klíče na serveru pošlete `age -d -i klíč archiv` přes SSH do téhož příkazu
`docker compose run … -T`, s `-` místo cesty k archivu, bez `--identity` a bez mountu `/key`.
Pokud obnova skončí chybou nebo se přeruší proud, neměňte `.env`; původní služby můžete
spustit s dosavadním nastavením.

Po úspěšném dokončení zkontrolujte potřebné účty a data v nové databázi. Relace ani hesla
z archivu se nepřenášejí. Stávající heslo převezme jen účet se shodným ID a e-mailem;
ostatním ho nastaví správce přes `user:create`.

1. Ještě se zastaveným API spusťte `npm run secrets -- --rotate-session-key` a hned poté
   `npm run secrets -- --drop-previous-session-key`. Původní cookies pak nebudou platit ani při návratu.
2. Do `.env` uložte `ONWARD_DATABASE=onward_recovered`. Spusťte `docker compose up -d --wait mongo api`.
   Compose znovu použije stejný svazek a nastaví MongoDB práva pro novou databázi; web zůstane zastavený.
3. Ověřte obnovená data a přihlášení. Až pak spusťte `docker compose up -d --wait web`
   a `docker compose up -d backup`.
   Pokud ověření neprojde, ještě před zpřístupněním webu zastavte API, vraťte původní
   `ONWARD_DATABASE` a stejným postupem spusťte nejdřív MongoDB a API, potom web a zálohu.
   Nový klíč cookie ponechte. Po obnovení provozu prostý návrat přepíše pohled na novější zápisy;
   případný další rollback proto nejdřív posuďte a ověřte jako novou obnovu.

## 7. Rizika a otevřené otázky

| # | Riziko / otázka | Návrh |
|---|---|---|
| 1 | Bez sítě nejde zapisovat (mobil v metru). | MVP: pozastavené mutace se odešlou po obnovení sítě, dokud je stránka otevřená. Plný offline (PWA, uložená cache a fronta) v roadmapě. Příkazy s klientskými id jsou na to připravené. **Aktualizace (N7):** vyřešeno, fronta a cache přežijí i zavření prohlížeče. |
| 2 | Vize neřeší přidání nebo přesun otevřeného úkolu pod hotového rodiče. | Odvozeno z invariantu „hotový rodič = hotový podstrom“: hotoví předci se znovu otevřou, stejně jako při znovuotevření pod-úkolu. **K potvrzení.** |
| 3 | Nejbližší termín na kartě S1: jen úkoly nejvyšší úrovně, nebo všechny? | Návrh: všechny otevřené úkoly projektu. |
| 4 | Délkové limity názvů a poznámky | návrh 200 / 500 / 20 000 znaků |
| 5 | Velký projekt (> ~5 000 úkolů) zpomalí příkazy, které načítají celý projekt. | Pro osobní použití nepravděpodobné. Řešení: pole `ancestors` a dotazy na podstrom (3.1). **Aktualizace (TS6):** kvóta 5 000 úkolů na projekt (`QUOTA_TASKS_PER_PROJECT`) velikost projektu omezuje. **Aktualizace (TS14):** příkazy načítají jen potřebnou část projektu (3.1, 4.2); úprava úkolu v projektu s 5 000 úkoly trvá ~4 ms místo ~100 ms. Celý projekt dál čtou smazání projektu, export CSV a obrazovka projektu. |
| 6 | Single-node replica set nemá vysokou dostupnost. | Pro osobní nástroj přijatelné. Zálohy chrání před ztrátou dat, ne před výpadkem. |
| 7 | Souběžné úpravy z více zařízení | `projects.rev` serializuje zápisy a pravidla se vyhodnotí nad čerstvým stavem. U atributů (PATCH) vyhrává poslední zápis po jednotlivých polích. **N18:** další zařízení obnoví dotčená data po oznámení z `/api/events`; po výpadku je ověří po novém připojení. Jedna instance API používá `EVENTS_BACKEND=memory`; více instancí nad stejnou MongoDB musí používat `changestream` na všech. |
