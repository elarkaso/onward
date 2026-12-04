# Nice-to-haves (po MVP)

Verze 1.7 · 4. 12. 2026 · navazuje na *Fáze 4 — Nice-to-haves (po MVP)* v rámci `ONWARD-IMPLEMENTACNI-PLAN-MVP.md`

Seřazeno podle poměru přínos / náklad. Každá položka staví na hotovém MVP bez změny architektury.

Číslování: N3 se nepoužívá (už od verze 1.1). Položky N4–N13 odpovídají N3–N12 v tabulce fáze 4 v `ONWARD-IMPLEMENTACNI-PLAN-MVP.md`.

| # | Položka | Náklad | Poznámka k realizaci |
|---|---|---|---|
| — | všechny položky jsou hotové | | |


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

Úpravy v rámci verze 1.6:
položky N10 (rychlé zadání) a N11 (více uživatelů a registrace) hotové a odstraněny ze seznamu, viz `ONWARD-REPORT-N10-N11.md`. Rychlé zadání rozpoznává jen konec názvu; „více uživatelů“ znamená oddělené účty (registrace, změna hesla, smazání účtu), ne sdílení projektů.

Úpravy v rámci verze 1.7:
položky N12 (CI) a N13 (zanoření tažením) hotové a odstraněny ze seznamu, viz `ONWARD-REPORT-N12-N13.md`. Seznam je prázdný. Součástí je kontrola reportů N1–N13 a narovnání nalezených nesrovnalostí (tamtéž, kap. 4); doplněno vysvětlení chybějícího N3.
