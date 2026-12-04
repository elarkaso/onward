# Nice-to-haves (po MVP)

Verze 1.2 · 4. 12. 2026 · navazuje na *Fáze 4 — Nice-to-haves (po MVP)* v rámci `ONWARD-IMPLEMENTACNI-PLAN-MVP.md`

Seřazeno podle poměru přínos / náklad. Každá položka staví na hotovém MVP bez změny architektury.

| # | Položka | Náklad | Poznámka k realizaci |
|---|---|---|---|
| N4 | Pohledy „Dnes“ a „Nadcházející“ | M | index `{ownerId, done, due}`, nový čtecí model |
| N5 | Vyhledávání | M | MongoDB text index nad `title` a `note` |
| N6 | Koš (obnovení starších akcí) | M | delší TTL `ops`, obrazovka nad smazanými před-obrazy |
| N7 | Offline / PWA | L | service worker, persistovaná cache TanStack Query, fronta mutací (klientská id jsou připravená) |
| N8 | i18n (angličtina) | M | texty podle `code` jsou už oddělené od API |
| N9 | Řazení podle termínu / priority, „Skrýt dokončené“ | S | čistě klientské, nad stromem z domény |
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