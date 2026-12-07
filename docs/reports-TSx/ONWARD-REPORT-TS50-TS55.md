# Onward — report z implementace TS50–TS55

Verze 1.0 · 7. 12. 2026 · navazuje na [`TECHDEBT-AND-SECURITY.md`](../TECHDEBT-AND-SECURITY.md) (v1.16)

| Položka | Změna | Co ověřuje regrese |
|---|---|---|
| **TS50** Značka po trvalém smazání | Když trvalé smazání ponechá poslední operaci jako značku kvůli pořadí „Zpět“, zmizí z ní i souhrn položky (název, počty, ID). Zadržená velikost se přepočte z menší značky. Migrace `ts50-purged-trash-summary` odstraní souhrn ze značek vzniklých dřív a srovná počítadla dotčených účtů. | Po trvalém smazání značka neobsahuje název, počítadlo odpovídá měření z dat, koš je prázdný a „Zpět“ vrací 409 `UNDO_STALE`. Migrace starou značku vyčistí a migrace TS13 souhrn nevrátí. |
| **TS51** Stav rozhraní po odhlášení | Jediná funkce `resetUserState()` (`apps/web/src/app/resetUserState.js`) vynuluje toast „Zpět“, `lastOpId`, rozbalené úkoly, dialogy, předvolby zobrazení podle projektů a seznam odmítnutých změn. Volá se při odhlášení, smazání účtu, 401 / `SESSION_REVOKED`, přihlášení jiného účtu i při změně účtu v jiné kartě. Motiv, jazyk, zkratky a rozsah „Nadcházejících“ zůstávají jako nastavení zařízení. | Po každé z cest odhlášení je stav prázdný a druhý účet nevidí toast ani „Zpět“ prvního. Změna účtu v jiné kartě vyčistí paměť této karty; nastavení zařízení zůstanou. |
| **TS52** Smazání účtu | `changeEvents` má index `{ ownerId: 1 }`. Všechny mazací dotazy smazání účtu jsou pokryté indexem. | `explain` každého mazacího filtru ukazuje `IXSCAN` bez `COLLSCAN`; smazání účtu nechá události ostatních vlastníků beze změny. |
| **TS53** Nový den v „Dnes“ | Datum pro přehledy, odznak „Dnes“, karty projektů, řádky úkolů, rychlé zadání a koš dává `useToday()` (`apps/web/src/api/today.js`). Přepne se o místní půlnoci (i při 23/25h dni), po návratu do karty a po probuzení zařízení. Když pro nový den nejsou data v cache, odvodí se z posledního uloženého „Dnes“ (úkoly s termínem do nového dne, bez hotových) a stránka offline upozorní, že jde o uložená data. Bez uloženého „Dnes“ se nic neodvozuje. | Jednotkové testy dat v několika časových pásmech a dnech přechodu času; časovač půlnoci, probuzení a návrat do karty; e2e `@pwa` se změnou dne offline (`page.clock`) i po připojení. |
| **TS54** Akce z přehledů offline | Dokončení, znovuotevření a změna termínu z „Dnes“ a „Nadcházejících“ použijí uložený stav projektu a vzniknou i offline (fronta v zařízení). Optimistická změna se promítne do uložených přehledů, hledání a odznaku „Dnes“; odmítnutí ji vrátí. Projekt, který v zařízení uložený není, offline změnit nejde a toast to řekne. Lokální přepisy řádků, které se mohly rozejít s frontou, jsou pryč. | Offline dokončení vytvoří záznam ve frontě, přežije obnovení stránky a po připojení se odešle; neuložený projekt skončí srozumitelnou chybou; posun termínu přesune řádek mezi přehledy. |
| **TS55** Odmítnuté čekající změny | Definitivně odmítnutý příkaz (i z fronty obnovené po načtení stránky) se zapíše do seznamu v zařízení: typ akce, název položky, důvod, čas. Seznam je v IndexedDB `onward-rejected`, oddělený podle účtu, nejvýš 50 záznamů. `ConnectionStatus` ukáže počet a dialog, kde jde každý záznam zavřít nebo vymazat všechny. Toast nově říká, o kterou položku šlo. | Dvě obnovené změny odmítnuté s 404 dají dva záznamy, které přežijí další obnovení; zavření klávesnicí funguje; jiný účet seznam nevidí a odhlášení ho smaže; limit 50. |

## Nasazení

- Při startu API proběhne migrace `ts50-purged-trash-summary` a vytvoří se index `changeEvents { ownerId: 1 }`. Na velké kolekci `changeEvents` se index staví při prvním startu.
- Web používá novou databázi IndexedDB `onward-rejected`; starší otevřené karty s ní nekolidují (žádná změna verze `onward-queue`). Po nasazení stačí karty obnovit.
- Seznam odmítnutých změn se maže s ostatními daty zařízení, tedy i při 401 nebo odvolání přihlášení.

## Omezení

- Offline změny z přehledů fungují jen u projektů, jejichž stav je v zařízení uložený (projekt byl na zařízení otevřen).
- „Nadcházející“ odvozené offline pro nový den neobsahuje úkoly za koncem původního rozsahu, dokud se zařízení nepřipojí.
- Dokončený úkol zůstane v přehledu jako hotový řádek až do obnovení dat ze serveru.
- Trvalá chyba 5xx se do seznamu odmítnutých změn zatím nedostane; řeší ji TS56.

## Ověření

- `npm run typecheck`, `npm run lint` a `prettier --check` na změněných souborech prošly.
- `packages/domain`: 297 testů; `apps/web`: 274 testů ve 33 souborech.
- API nad MongoDB (Testcontainers): 146 testů v 11 souborech (koš, retence, účty, migrace, události, audit, kvóty, příkazy, relace, přehledy).
- Playwright: projekt `pwa` 5 scénářů (`views-offline`, `trash-offline`), projekt `desktop` 13 scénářů (přehledy a hledání, účty, opakování příkazů, živá synchronizace).
