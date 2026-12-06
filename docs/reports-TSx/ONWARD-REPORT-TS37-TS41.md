# Onward — report z implementace TS37–TS41

Verze 1.0 · 6. 12. 2026 · navazuje na [`TECHDEBT-AND-SECURITY.md`](../TECHDEBT-AND-SECURITY.md) (v1.13)

| Položka | Změna | Co ověřuje regrese |
|---|---|---|
| **TS37** Změny hesla a souběžná přihlášení | Relace je svázaná s verzí účtu z okamžiku ověření hesla. Web mění heslo a verzi zachovaného zařízení v jedné transakci; reset přes CLI odvolá všechna zařízení. Relace z doby před TS37 zůstávají platné do odvolání. | Přihlášení pozastavené těsně před zápisem relace nepřežije změnu hesla na webu ani reset přes CLI. Ani existující záznam staré verze neotevře data. |
| **TS38** Oprávnění lokálních záloh | Složka `0700`, pracovní soubory a hotové archivy `0600`, i bez age. Zálohování omezí práva i souborům z předchozích běhů. | Režimy nešifrovaného a šifrovaného archivu, staršího archivu a rozpracovaného souboru. |
| **TS39** HTTP cache API | API i Caddy vracejí `Cache-Control: no-store`; pravidla pro statiku a IndexedDB se nemění. | Data účtu, relace, projekty, export a chyby mají `no-store` přímo i přes proxy, statické soubory si drží původní režimy. |
| **TS40** Bezpečná obnova DB | Obnova do nové databáze; ověření kolekcí před oznámením úspěchu. Databázi ručně přepíná až správce. Z archivu se nepřenášejí hesla ani relace; aktuální heslo lze převzít jen při shodě ID a e-mailu. | Neúplný proud ze stdin kandidáta nezpřístupní a nemění data ani odpovědi původního API. Existující či aktivní databázi nelze zvolit jako kandidáta. |
| **TS41** Trvanlivá fronta offline změn | Příkazy se ukládají samostatně podle klíče, nezávisle na snímku cache. Místní uložení se zobrazí až po potvrzení zápisu. Odhlášení i změna účtu vyčistí frontu a cache a zneplatní dřívější příkazy z ostatních karet. | Obnovení stránky hned po potvrzení místního uložení, nezávislé změny ve dvou offline kartách a zákaz odeslání příkazu pod novým účtem. |

## Nasazení

- Při aktualizaci zabezpečte existující archivy. Nepředpokládejte, že změna oprávnění odstraní dříve zkopírovaná data.
- `restore --to-db` znamená **nové jméno kandidáta**, nikoli přepsání databáze. Pro ostrou obnovu a návrat použijte [provozní návod](../ONWARD-ARCHITEKTURA.md#ochrana-a-obnova-serverových-záloh).
- Při práci bez sítě zavřete kartu až po potvrzení, že změna čeká v zařízení. Při chybě zápisu ponechte kartu otevřenou do odeslání. Platnost klíče pro doručení se nemění (TS33).
- Před nasazením nechte dříve otevřené karty odeslat jejich změny a pak je obnovte. Čekající změny z dřívějšího snímku se převedou jednorázově.
- TS40 ověřuje úplné přečtení archivu a kontrolu kolekcí; konzistence snímku vytvořeného za souběžného zápisu je samostatný úkol TS43.

## Ověření

- 74 vybraných testů API (relace, účty, audit, CSRF, export a zálohování) prošlo.
- 111 vybraných testů webu prošlo, včetně fronty, potvrzování zápisu a přechodu mezi účty.
- Produkční smoke: pět vybraných testů prošlo, včetně účtů a chyb s `no-store` za Caddy, pravidel statiky a startu bez sítě.
- 11 scénářů Playwright prošlo, včetně okamžitého obnovení dvou offline karet, doručení obou změn po připojení a odhlášení.
- V izolovaném Compose ověřeno `0700` na hostitelském adresáři a `0600` na nešifrovaných archivech. Neúplný proud nezměnil původní API; po úplné obnově šlo API přepnout na kandidáta a úspěšně vrátit na původní databázi.
