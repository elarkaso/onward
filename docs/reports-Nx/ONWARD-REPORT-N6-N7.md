# Onward — report z implementace N6 (koš) a N7 (offline / PWA)

Verze 1.0 · 4. 12. 2026 · navazuje na `ONWARD-NICE-TO-HAVES.md` (v1.3) a předchozí reporty (`…-MVP`, `…-N1-N2`, `…-N4-N5`)

Stejný styl jako dříve: nejdřív „proč“, potom „jak“ na skutečném kódu. N7 je největší změna od MVP. Mění to, kdy a jak se příkazy odesílají na server, proto mu report věnuje víc prostoru.

## 1. Shrnutí

| Položka | Co uživatel dostal |
|---|---|
| **N6** Koš | Smazané úkoly (i s pod-úkoly), oddíly a projekty zůstávají **30 dní v koši** (navigace → **Koš**, `/kos`). Jdou obnovit i po jiných změnách, kdy už „Zpět“ nefunguje. Obnovení jde samo vrátit (Zpět, `Ctrl+Z`). Trvalé smazání jedné položky i „Vysypat koš“ se potvrzuje. |
| **N7** Offline | Aplikace se **otevře bez sítě** (service worker) s posledními daty (IndexedDB). Změny provedené offline se uloží v zařízení, **přežijí zavření prohlížeče** a odešlou se po připojení. Lišta nahoře hlásí „Jste offline“ a počet čekajících změn. |
| **N7** PWA | Aplikaci jde **nainstalovat** (manifest, ikony, `display: standalone`). Nová verze se načte, až to uživatel potvrdí v toastu „Je připravená nová verze Onwardu. · Načíst“. |

| Kontrola | Výsledek |
|---|---|
| Unit testy domény | 99/99 (7 nových) |
| Integrační testy API (skutečná MongoDB) | 64/64 (9 nových) |
| Komponentové testy FE | 69/69 (10 nových) |
| E2E v prohlížeči | 21/21 (4 nové; offline test běží nad produkčním buildem se service workerem, 3× po sobě stabilně) |
| ESLint, build | čisté |

## 2. N6 — koš

### 2.1 Na čem stojí: před-obraz už existoval

Od MVP ukládá každá operace **před-obraz**, tedy stav dotčených dokumentů před změnou (report MVP 5.5). U smazání (`task.delete`, `section.delete`, `project.delete`) obsahuje před-obraz přesně to, co zmizelo. Architektura to předvídala: *„Koš z roadmapy znamená delší TTL operací a obrazovku nad nimi.“* Koš proto nepotřebuje novou kolekci, jen tři věci:

1. smazání se nesmí po 24 hodinách mazat,
2. obnovení musí fungovat i po dalších změnách,
3. obrazovku.

### 2.2 TTL podle typu operace

Dosud měla kolekce `ops` TTL index na `at` (24 h pro všechno). Nově má každá operace pole `expiresAt` a TTL index `{expiresAt: 1}` s `expireAfterSeconds: 0` („smaž v uvedený čas“):

```js
// apps/api/src/db/run-command.js
export function opRetentionMs(type) {
  return DELETE_OP_TYPES.includes(type) ? TRASH_RETENTION_DAYS * DAY_MS : DAY_MS;
}
```

**Migrace** (`db/mongo.js`, `migrateOpsTtl`) běží při startu API a je idempotentní: smaže starý index `at_1`, doplní `expiresAt = at + 24 h` operacím, které ho nemají, a založí nový index. Na vývojové databázi proběhla při restartu API, integrační test ji ověřuje na „starém“ dokumentu.

### 2.3 Proč obnovení není „Zpět“

„Zpět“ vrací před-obraz naslepo, a proto smí jen **poslední** operaci (I9): data se mezitím nezměnila. Z koše se obnovuje klidně po týdnu, kdy rodič úkolu mezitím zmizel, oddíl byl smazán nebo projekt archivován. Slepé vrácení by porušilo invarianty. Obnovení je proto **nový doménový příkaz** `trash.restore` (`packages/domain/src/commands/trash.js`), který pravidla vynutí znovu:

| Situace při obnovení | Co se stane |
|---|---|
| položka už existuje (vrácena jinak) | `409 TRASH_CONFLICT` |
| projekt úkolu / oddílu je smazaný | `409 TRASH_TARGET_MISSING`: „Obnovte z koše nejdřív projekt“ |
| projekt je archivovaný | `409 PROJECT_ARCHIVED` (I5) |
| oddíl úkolu mezitím zmizel | úkol s podstromem jde do **prvního oddílu** projektu (I2) |
| rodič úkolu mezitím zmizel | úkol se stane úkolem **nejvyšší úrovně** (I3) |
| rodič je mezitím hotový, obnovovaný úkol otevřený | hotoví předci se **znovu otevřou** (I4, sdílená funkce `reopenDoneAncestors`) |
| jinak | úkol se vrátí na **původní místo** (původní `rank`) |

Server spouští `trash.restore` **stejným `runCommand`** jako každý jiný příkaz: transakce, revize, záznam operace. Proto jde i obnovení vrátit („Zpět“). `runCommand` dostal dva volitelné parametry:

```js
await runCommand(app.mongo, {
  type: 'trash.restore',
  input: { deleted },                              // smazané dokumenty z před-obrazu
  opFields: { sourceOpId: opId },                  // obnovení si pamatuje, odkud přišlo
  afterWrite: async (session) => {                 // ve stejné transakci označí položku
    const marked = await ops.updateOne({ _id: opId, ...inTrash(ownerId) },
      { $set: { restoredAt: new Date() } }, { session });
    if (marked.modifiedCount !== 1) throw new DomainError('TRASH_CONFLICT'); // souběh → zrušit vše
  },
});
```

„Zpět“ po obnovení položku znovu smaže a `undo.js` podle `sourceOpId` vrátí `restoredAt: null`, takže se položka vrátí do koše.

### 2.4 Trvalé smazání a pravidlo I9

Trvale smazanou položku nejde jen vymazat z kolekce `ops`. Pokud by šlo o poslední operaci, stala by se „poslední“ ta předchozí a `Ctrl+Z` by vrátil starší změnu, ačkoli mezitím proběhly jiné. To by porušilo I9. Trvalé smazání proto jen **zahodí před-obraz** a nastaví `purgedAt`. Záznam se `seq` zůstane, dokud nevyprší, a „Zpět“ na něm odpoví `UNDO_STALE`.

### 2.5 API a obrazovka

| Metoda a cesta | Význam |
|---|---|
| `GET /api/trash` | položky: `{opId, kind, title, counts, deletedAt, expiresAt, projectName, sectionName}`. Název projektu je `null`, když projekt mezitím zmizel. |
| `POST /api/trash/:opId/restore` | obnovení → `{opId, rev, changes, projectIds}` |
| `DELETE /api/trash/:opId`, `DELETE /api/trash` | trvalé smazání jedné / všech položek |

Obrazovka `features/trash/TrashPage.jsx` ukazuje ke každé položce, co to je a kde ležela („Úkol · Byt › Backlog · 2 pod-úkoly“), kdy byla smazaná („dnes 13:55“) a kdy zmizí („trvale se smaže za 30 dní“). Potvrzovací dialog začíná fokusem na „Zrušit“ jako D2.

**Změněné texty:** potvrzení smazání (D2) už neříká „Akci nelze vrátit“, ale „Smazané položky najdete 30 dní v koši“. V archivu a v nabídce archivovaného projektu je „Smazat“ místo „Smazat trvale“.

## 3. N7 — offline a PWA

### 3.1 Tři vrstvy

```mermaid
flowchart TB
  SW["Service worker (Workbox)<br/>HTML, JS, CSS, písmo, ikony"] -->|aplikace se otevře bez sítě| APP["React aplikace"]
  APP --> QC["TanStack Query<br/>cache dat + fronta příkazů"]
  QC <-->|uložení / obnovení| IDB[("IndexedDB<br/>onward / query-cache")]
  QC -->|"po připojení"| API["API"]
```

| Vrstva | Co ukládá | Proč tady |
|---|---|---|
| **Service worker** (`vite-plugin-pwa`) | soubory aplikace (precache) | soubory se mění jen s novou verzí; Workbox ví, jak je verzovat |
| **TanStack Query + IndexedDB** | data z API a čekající příkazy | Query ví, co je čerstvé, co zastaralé a co čeká na odeslání. Service worker by o tom nevěděl nic. |
| **onlineManager** | stav připojení | pozastaví odesílání bez sítě a po připojení pokračuje |

Service worker **záměrně neukládá `/api`**: precache obsahuje jen soubory aplikace a `runtimeCaching` není nastavené. `navigateFallbackDenylist: [/^\/api\//]` navíc zajistí, že navigace na `/api/…` nedostane `index.html`. Kdyby data cachovaly dvě vrstvy, rozcházely by se.

### 3.2 Klíčový refaktoring: příkaz jako čistá data

Do N7 nesl každý příkaz svou logiku v uzávěrech (closures) funkce `runCommand`, třeba `mutationFn: () => request(... prepared.input)`. Funkce ale nejde uložit do IndexedDB. Po zavření prohlížeče by čekající příkaz neměl čím se odeslat. Řešení má tři části:

1. **Proměnné mutace jsou čistá data**: `{type, input, projectId, targetProjectId}`. Vstup se ověří a očistí doménovým `parseInput` hned na začátku, takže ho jde uložit.
2. **Odeslání a společné zpracování** jsou zaregistrované v `QueryClient`, ne v komponentě:

   ```js
   // apps/web/src/api/useCommand.js
   queryClient.setMutationDefaults(['command'], {
     mutationFn: sendCommand,            // ({type, input}) → HTTP podle kontraktu
     retry: shouldRetry,                 // jen chyba sítě (NETWORK); 409 apod. ne
     retryDelay,                         // 1 s, 2 s, 4 s … nejvýš 30 s
     onSuccess: /* sloučit změny ze serveru, lastOpId pro Zpět */,
     onError:   /* toast ⚠, po dokončení fronty načíst data znovu */,
   });
   ```

   Příkaz obnovený z IndexedDB po restartu tak ví, jak se odeslat i co udělat s odpovědí.
3. **Věci vázané na konkrétní kliknutí** zůstávají u volajícího: optimistická změna (`onMutate`), toast „Dokončeno · Zpět“ a návrat snapshotu při chybě. TanStack Query u obnovené mutace `onMutate` znovu nespouští (optimistická změna už je v uložené cache), což jsme ověřili ve zdrojovém kódu knihovny.

Pořadí příkazů v projektu dál drží `scope: {id: projectId}`. Uloží se i do IndexedDB, takže fronta po restartu odchází ve stejném pořadí.

### 3.3 Uložená cache

```js
// apps/web/src/app/persist.js
const store = createStore('onward', 'query-cache');                 // idb-keyval
export const persister = createAsyncStoragePersister({
  storage: { getItem: (k) => get(k, store), setItem: (k, v) => set(k, v, store), removeItem: … },
  serialize: (data) => data, deserialize: (data) => data,           // žádný JSON!
});
```

- **Proč IndexedDB a ne localStorage:** localStorage má limit kolem 5 MB a ukládá jen text. Stav projektu je v cache jako `Map` (`createState`) a `JSON.stringify(new Map())` vrátí `{}`, tedy data by se tiše ztratila. IndexedDB ukládá objekty strukturovaným klonováním včetně `Map`, proto `serialize` nic nepřevádí.
- **Co se ukládá:** úspěšná data kromě výsledků hledání a všechny nedokončené příkazy (i ty, které právě odcházely, když se stránka zavřela).
- `gcTime` i `maxAge` jsou 7 dní: aplikaci jde otevřít offline i po týdnu.
- `buster: 'onward-cache-v1'`: když se změní tvar dat, stará uložená cache se zahodí.
- Po načtení uložené cache `PersistQueryClientProvider` zavolá `resumePausedMutations()` a fronta se odešle, pokud je síť.

**Soukromí:** odhlášení smaže paměť i IndexedDB (`clearPersistedCache`). Přihlášení jiného účtu na stejném zařízení začne s prázdnou cache (`onward.lastUser` v localStorage).

### 3.4 Odolnost

| Situace | Chování |
|---|---|
| bez sítě (`navigator.onLine = false`) | příkaz se provede v cache a čeká. Lišta: „Jste offline. 2 změny čekají v tomto zařízení a odešlou se po připojení.“ |
| síť je, ale server neodpovídá | příkaz se opakuje s rostoucí pauzou (nejvýš 30 s). Lišta po 1,5 s: „Server je nedostupný. …“ |
| aplikace otevřená bez sítě | `onlineManager.setOnline(navigator.onLine)` při startu; TanStack jinak předpokládá „online“ |
| opakované odeslání (odpověď se ztratila) | „vytvoř“ je idempotentní (MVP). Dokončit, přesunout nebo upravit znovu dá stejný výsledek. Opakované smazání skončí 404 a data se načtou ze serveru. |
| „Zpět“ offline | rovnou hláška „Zpět funguje jen online“, protože I9 musí ověřit server |
| hledání offline | „Hledání funguje jen online“ (hledá se na serveru i v projektech, které zařízení nemá) |
| stránka, jejíž data zařízení nemá | „Jste offline a tato data zatím nejsou uložená v zařízení. Zobrazí se po připojení.“ místo nekonečného „Načítání…“ (`LoadingMessage`, `fetchStatus === 'paused'`) |

### 3.5 PWA a aktualizace

- `vite.config.js` → `VitePWA({ registerType: 'prompt', manifest: …, workbox: … })` generuje `sw.js` a `manifest.webmanifest`.
- **Ikony** (`apps/web/public/icons/`): SVG, PNG 192 a 512, maskovatelná 512 (pro Android, s ochrannou zónou) a `apple-touch-icon`. PNG jsou vykreslené ze SVG zdrojů ve stejné složce.
- **Aktualizace** (`app/pwa.js`): nová verze se nenačte sama uprostřed práce. Toast nabídne „Načíst“. Toast proto umí vedle „Zpět“ i vlastní akci (`showToast({ action: { label, run } })`).
- Service worker se registruje jen v produkčním buildu. Ve vývoji by bojoval s Vite o stejné soubory.
- Caddy posílá `sw.js` a manifest s `Cache-Control: no-cache`, aby prohlížeč novou verzi vždy našel.

## 4. Testy

| Úroveň | Soubor | Co hlídá |
|---|---|---|
| unit | `packages/domain/test/trash.test.js` | popis položky; obnovení na původní místo; chybějící rodič → nejvyšší úroveň; chybějící oddíl → první oddíl; hotový rodič se znovu otevře (I4); celý projekt i se stavem archivu; `PROJECT_ARCHIVED`, `TRASH_CONFLICT`, `TRASH_TARGET_MISSING` |
| integrační | `apps/api/test/trash.test.js` | seznam a 30 dní vs. 24 h; obnovení po jiných změnách a **Zpět obnovení vrátí položku do koše**; obnovení projektu; úkol ze smazaného projektu až po obnovení projektu; položka vrácená „Zpět“ v koši není; trvalé smazání a I9; soukromí (I8); migrace TTL |
| komponentové | `features/trash/TrashPage.test.jsx`, `api/offline.test.jsx` | texty času; popis položek; obnovení s „Zpět“; potvrzení trvalého smazání; vysvětlení `TRASH_TARGET_MISSING`. **Offline změna → uložení (dehydrate + structuredClone) → nový klient → připojení → odeslání a sloučení**; opakování jen u chyby sítě; hledání se neukládá; lišta stavu s počtem změn |
| E2E | `e2e/trash-offline.spec.js` | koš: smazat → jiná změna → obnovit → Ctrl+Z → zpět v koši, vysypání, axe. PWA: manifest; **offline obnovení stránky, změna offline, další obnovení offline, připojení → úkol je na serveru** (projekt `pwa` nad `vite build` + `vite preview`) |

Nový Playwright projekt `pwa` spouští produkční build se service workerem na portu 5175. Ve vývojovém serveru service worker neběží, takže tam offline obnovení stránky skončí chybou prohlížeče.

## 5. Odchylky a rozhodnutí

| Téma | Rozhodnutí | Proč |
|---|---|---|
| rozsah koše | smazané úkoly, oddíly a projekty | „obnovení starších akcí“ jiných typů (např. dokončení před třemi dny) nemá bez redo smysl, stačí je udělat znovu. Smazání je jediná akce, kde se ztrácí data. |
| úložiště cache | IndexedDB (`idb-keyval`), ne localStorage | `Map` ve stavu projektu a limit 5 MB |
| aktualizace aplikace | `registerType: 'prompt'` | automatické přepnutí verze uprostřed práce by mohlo přerušit rozepsaný úkol |
| PWA ikony | předgenerované PNG v repozitáři | bez další build závislosti (`@vite-pwa/assets-generator`) |

## 6. Omezení

- **Vypršelé přihlášení během offline práce:** fronta po připojení dostane 401, změny se vrátí a po přihlášení je potřeba je udělat znovu. **Aktualizace (TS3):** po 401 se navíc smažou data i fronta uložené v zařízení (jako při odhlášení) a odvolané přihlášení (`SESSION_REVOKED`) vysvětlí přihlašovací obrazovka.
- **Konflikt dvou zařízení** po dlouhé offline práci řeší server jako dřív: invarianty se vyhodnotí nad čerstvým stavem a atributy vyhrává poslední zápis. Sloučení s výběrem verze uživatelem MVP nemá.
- **Bez sítě nefunguje:** „Zpět“, koš, import a export a hledání. Všechny potřebují server a říkají to.
- **iOS Safari** může data webové aplikace po několika týdnech nepoužívání smazat. Na serveru je ale vše, co se stihlo odeslat.

## 7. Kudy do kódu

| Soubor | Obsah |
|---|---|
| `packages/domain/src/commands/trash.js` | `restoreDeleted`, `describeDeleted`, `DELETE_OP_TYPES`, `TRASH_RETENTION_DAYS` |
| `apps/api/src/routes/trash.js` | `/api/trash…` |
| `apps/api/src/db/run-command.js` | `opRetentionMs`, `opFields` / `afterWrite` v `runCommand` |
| `apps/api/src/db/mongo.js` | migrace TTL na `expiresAt` |
| `apps/api/src/db/undo.js` | `purgedAt`, vrácení obnovení do koše |
| `apps/web/src/features/trash/TrashPage.jsx` | obrazovka Koš |
| `apps/web/src/api/useCommand.js` | `registerCommandDefaults`, `runCommand` s daty místo uzávěrů, `shouldRetry` |
| `apps/web/src/app/queryClient.js` | `gcTime`, výchozí stav připojení |
| `apps/web/src/app/persist.js` | IndexedDB persister, co se ukládá, mazání při odhlášení |
| `apps/web/src/app/ConnectionStatus.jsx` | lišta offline / čekající změny |
| `apps/web/src/app/pwa.js`, `apps/web/vite.config.js` | service worker, manifest, aktualizace |
| `apps/web/src/app/LoadingMessage.jsx` | „Načítání…“ vs. „Jste offline a data nejsou v zařízení“ |
