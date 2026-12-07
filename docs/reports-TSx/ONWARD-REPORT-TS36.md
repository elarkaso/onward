# Onward — report z implementace TS36

Verze 1.0 · 7. 12. 2026 · navazuje na [`TECHDEBT-AND-SECURITY.md`](../TECHDEBT-AND-SECURITY.md) (v1.17)

| Položka | Změna | Co ověřuje regrese |
|---|---|---|
| **TS36** Offline testy bez pevného čekání | Nový pomocník `expectPersisted` (`e2e/persisted-cache.js`) čte uloženou cache přímo z IndexedDB (`onward` / `query-cache`, klíč `onward-cache`) a čeká, až obsahuje konkrétní úspěšné dotazy, případně s daným textem v datech. Nahradil všech sedm `waitForTimeout(1500)` v `e2e/trash-offline.spec.js`, `e2e/views-offline.spec.js` a `e2e/smoke/stack.spec.js`. Testy před obnovením a před odpojením čekají na přihlášeného uživatele, stav otevřeného projektu, pohled „Dnes“ nebo seznam projektů; po obnovení dál ověřují chování z pohledu uživatele. Zápis čekající změny dál potvrzuje lišta „změna čeká v tomto zařízení“ (TS41). | Pokud cache potřebný dotaz neuloží do 10 s, test selže se seznamem chybějících klíčů místo pozdější nejasné chyby offline. Čtení IndexedDB databázi nezakládá, takže nenaruší první zápis aplikace. |

## Ověření

- ESLint a Prettier nad `e2e/` prošly; v `e2e/` nezůstalo žádné `waitForTimeout`.
- Playwright, projekt `pwa`: `trash-offline` a `views-offline` (5 scénářů) dvakrát po sobě prošly, celkem 15,1 s místo dřívějších 18,9 s.
- Produkční smoke (`npm run smoke`) prošel: 12 scénářů včetně přihlášení a startu aplikace bez sítě.

## Omezení

- Scénáře v `views-offline.spec.js` zakládají úkoly se stálými názvy ve sdíleném testovacím účtu. Při `--repeat-each` v jednom běhu proto další opakování narazí na stejně pojmenované řádky (strict mode); běžné běhy začínají s čistou databází.
- Časové čekání zůstává jen tam, kde je cílem testu čas: v smoke testu limitu příjmu těla požadavku v Caddy (TS45).
