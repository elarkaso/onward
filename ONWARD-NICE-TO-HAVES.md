# Nice-to-haves (po MVP)

Verze 1.5 · 4. 12. 2026 · navazuje na *Fáze 4 — Nice-to-haves (po MVP)* v rámci `ONWARD-IMPLEMENTACNI-PLAN-MVP.md`

Seřazeno podle poměru přínos / náklad. Každá položka staví na hotovém MVP bez změny architektury.

| # | Položka | Náklad | Poznámka k realizaci |
|---|---|---|---|
| N10 | Rychlé zadání („zítra !!“) | S | parser v doméně, sdílený |
| N11 | Více uživatelů a registrace | M | `ownerId` je všude od začátku |
| N12 | CI (GitHub Actions): lint, testy, e2e, build images | S | |
| N13 | Zanoření tažením (vodorovný posun) | M | dnd-kit projekce hloubky |


Instrukce pro AI Agenta:
V případě zadání některé z těchto položek Nx vypracuj implementační report a tento seznam uprav podle stavu položky (tj. v případě úspěšného vyhotovení položky tu položku smaž)

Úpravy v rámci verze 1.1:
položka N2 rozšířena o formát CSV

Úpravy v rámci verze 1.2:
položky N1 (tmavé téma) a N2 (export / import JSON + CSV) hotové a odstraněny ze seznamu, viz `ONWARD-REPORT-N1-N2.md`

Úpravy v rámci verze 1.3:
položky N4 (pohledy „Dnes“ a „Nadcházející“) a N5 (vyhledávání) hotové a odstraněny ze seznamu, viz `ONWARD-REPORT-N4-N5.md`. Vyhledávání místo textového indexu MongoDB (bez podpory češtiny a hledání části slova) používá regulární výraz nezávislý na diakritice.

Úpravy v rámci verze 1.4:
položky N6 (koš) a N7 (offline / PWA) hotové a odstraněny ze seznamu, viz `ONWARD-REPORT-N6-N7.md`. Koš pokrývá smazané úkoly, oddíly a projekty (30 dní); obnovení jiných starších akcí do rozsahu nepatří.

Úpravy v rámci verze 1.5:
položky N8 (angličtina) a N9 (řazení podle termínu / priority, „Skrýt dokončené“) hotové a odstraněny ze seznamu, viz `ONWARD-REPORT-N8-N9.md`. Překlady jsou bez knihovny (`Intl.PluralRules`, `Intl.DateTimeFormat`); řazení a skrytí si pamatuje zařízení pro každý projekt zvlášť.
