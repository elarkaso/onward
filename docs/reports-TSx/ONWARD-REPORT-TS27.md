# Onward — report z implementace TS27

Verze 1.0 · 6. 12. 2026 · navazuje na [`TECHDEBT-AND-SECURITY.md`](../TECHDEBT-AND-SECURITY.md) (v1.10)

API při startu ověří limity, kvóty, port, lhůtu záloh a `COOKIE_SECURE`. Chyba pojmenuje proměnnou a povolený formát, ale neopakuje zadanou hodnotu. Neplatné nastavení zastaví start před čtením přihlašovacích souborů a připojením k MongoDB.

| Nastavení | Povolené hodnoty | Prázdné nebo nenastavené |
|---|---|---|
| `COOKIE_SECURE` | Přesně `true` nebo `false`. | `true` v produkci, `false` ve vývoji. Compose předává `true`. |
| `LOGIN_RATE_LIMIT`, `REGISTER_RATE_LIMIT`, `USER_RATE_LIMIT` | Kladná celá čísla. Meze nechávají místo pro další hodnotu počítadla a u přihlášení také pro 5× vyšší limit na klienta. | 10, 5 a 600. |
| `QUOTA_PROJECTS`, `QUOTA_SECTIONS`, `QUOTA_TASKS`, `QUOTA_TASKS_PER_PROJECT` | Nezáporná celá čísla v bezpečném rozsahu počítadla. Nula nedovolí nová data v dané kvótě; existující lze dál mazat. | Stávající kvóty. |
| `QUOTA_NOTES_MB` | Nezáporné desetinné MiB, např. `0.5`; zaokrouhlují se dolů na celé bajty. | 50 MiB. |
| `PORT` | Celé číslo od 0 do 65 535. Nula nechá systém vybrat volný port. | 3000. |
| `BACKUP_KEEP_DAYS` | Celé číslo od 1 do 106 751. Stejné meze platí při startu služby `backup`, aby API neuvádělo jinou lhůtu, než používá čištění archivů. | Compose a služba `backup`: 14 dní. Samostatné API mimo Compose: lhůta není známá. |

Celá čísla pište desítkově bez znaménka, mezer a úvodních nul. Nepoužívejte exponenciální zápis, jednotky v hodnotě ani desetinnou čárku. `NaN` a nekonečno nejsou platné hodnoty.

## Aktualizace a kontrola

Zkontrolujte `.env` podle [vzoru](../../.env.example) a znovu sestavte API i zálohovací službu (`docker compose up -d --build api backup`). Výchozí hodnoty se nemění a není potřeba migrace dat. Pokud služba odmítne start, opravte proměnnou jmenovanou v logu.

`config.test.js` ověřuje platné hodnoty, prázdná nastavení, hraniční vstupy a skutečné ukončení procesu API při chybě. `backup.test.js` ověřuje, že neplatná lhůta nespustí zálohování ani neodstraní starý archiv. Testy API dál kontrolují vynucení limitů, kvót a chování přihlašovacích cookies.
