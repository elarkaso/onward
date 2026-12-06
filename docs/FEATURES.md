# Funkce

Verze 1.0 · 7. 12. 2026 · navazuje na seznamy [`NICE-TO-HAVES.md`](NICE-TO-HAVES.md) a [`TECHDEBT-AND-SECURITY.md`](TECHDEBT-AND-SECURITY.md)

Seznam se zaměřuje na oddělení komplexnějších funkčností od drobností typu "nice to have", tyto komplexnější funkčnosti budou zapsané jako položky k implementaci v tomto seznamu.

Číslování: F1, F2, …; čísla se po dokončení položky znovu nepoužijí (jako N3 v `NICE-TO-HAVES.md`).

Sloupce: **Oblast** je část produktu, které se funkce týká. **Priorita** (vysoká / střední / nízká) určuje pořadí realizace. **Náklad** (S / M / L) odhaduje rozsah práce stejně jako v ostatních seznamech.

| # | Funkce | Oblast | Priorita | Náklad | Poznámka k realizaci |
|---|---|---|---|---|---|
| F1 | Free a placený tarif: rozsah funkcí podle účtu | Účty a tarify | vysoká | L | Dnes mají všechny účty stejné funkce i limity. Kvóty TS6 se nastavují pro celou instanci proměnnými `QUOTA_*` (`apps/api/src/config.js`, `DEFAULT_QUOTAS` v `apps/api/src/db/usage.js`). Přidat k účtu tarif (`free` / `paid`) a centrální mapu tarifů s kvótami a povolenými funkcemi. API bude oprávnění vynucovat při každém zápisu i čtení placené funkce, nejen skrytím v UI. Web zobrazí aktuální tarif, čerpání limitů a srozumitelně vysvětlí nedostupnou funkci. Stávající účty dostanou výchozí tarif migrací. Správce nastaví tarif přes CLI, dokud nebude existovat platební brána. Před implementací rozhodnout, které funkce a limity patří do jednotlivých tarifů, zda bude placená zkušební doba a jak se chová přechod na nižší tarif. Při přechodu se data nesmí mazat; obsah nad limitem zůstane čitelný a jen nepůjde rozšiřovat. Platby, fakturace a webhooky poskytovatele jsou samostatná položka. Ověřit vynucení limitů a funkcí na API pro oba tarify, přechod mezi nimi bez ztráty dat, offline frontu s odmítnutou placenou akcí a výchozí tarif po migraci. |

Instrukce pro AI Agenta:
V případě zadání některé z těchto položek Fx vypracuj implementační report a tento seznam uprav podle stavu položky (tj. v případě úspěšného vyhotovení položky tu položku smaž)