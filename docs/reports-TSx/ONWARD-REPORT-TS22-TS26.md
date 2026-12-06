# Onward — report z implementace TS22–TS26

Verze 1.0 · 6. 12. 2026 · navazuje na [`TECHDEBT-AND-SECURITY.md`](../TECHDEBT-AND-SECURITY.md) (v1.8)

| Položka | Změna | Co ověřuje regrese |
|---|---|---|
| **TS22** Přihlášení po obnově | Archivní relace se přeskočí, v cílové DB se relace smažou a předmigrační cookies přestanou platit. Účty se obnoví do dočasné kolekce a před nahrazením `users` se z ní odstraní archivní hashe. Hash z aktuální DB se zachová jen při shodě ID i e-mailu. | Šifrovaná obnova do existující DB zachová aktuální heslo a odmítne staré. Obnova ze stdin do prázdné DB vyžaduje nové heslo od správce. |
| **TS23** Ochrana importu | Kontrola zdroje požadavku, ověření relace a limit importu proběhnou před čtením těla. Parsování a limity velikosti těla zůstávají. | Pořadí kontrol bez platné relace, při překročení limitu a na hranici povolené velikosti těla. |
| **TS24** Rozpočet validace | Po ověření obálky se zkontrolují délky všech tří kolekcí, až pak jednotlivé záznamy. Validace končí u první neplatné položky; chyby obsahují nejvýš název kolekce a index, ne celý výpis Zod. | Nadlimitní kolekce vrátí `TOO_LARGE` i s neplatným záznamem. Menší neplatný soubor vrátí `INVALID_JSON`. |
| **TS25** Potvrzení odhlášení | Prohlížeč uloží záměr odhlášení před úklidem místních dat. Dokud server nevrátí `204`, web nezobrazí účet ani nenačte uložené dotazy a neodešle čekající změny. Pokus se opakuje při načtení, obnovení připojení nebo ručně. | Po odpovědi `503` a po chybě sítě zůstane účet skrytý i po obnovení stránky. Teprve potvrzení serveru otevře přihlášení a zneplatní původní relaci. |
| **TS26** Proudující export | JSON v1 proudí po jednotlivých dokumentech z jednoho snapshotu MongoDB. Řazení zajišťují indexy, takže server neskládá dokumenty ani celý soubor v paměti. Při obsazení slotů vrací API `429` s `Retry-After`; odpojení klienta nebo časový limit ruší čtení a uvolní slot. | Export a zpětný import drží formát i vlastnictví. Souběžný export stejného účtu a export nad limit instance se odmítne, po ukončení je nový požadavek možný. |

## Obnova serverové zálohy

> Historický postup. Od TS40 se záloha obnovuje do nové databáze; použijte
> [aktuální provozní návod](../ONWARD-ARCHITEKTURA.md#ochrana-a-obnova-serverových-záloh).

Používejte API a image `backup` z této nebo novější verze. Před obnovou do používané databáze zastavte API, aby se neměnily účty a nevznikaly nové relace. Spusťte ho až po úspěšné obnově a ověření dat. Příklad pro šifrovaný archiv v připojeném adresáři `/backup`:

```sh
docker compose stop api
docker compose run --rm --no-deps \
  -v ./secrets/mongo_root_password:/run/secrets/mongo_root_password:ro \
  -v ./onward-backup.key:/key:ro \
  -e MONGO_RESTORE_PASSWORD_FILE=/run/secrets/mongo_root_password \
  backup restore --identity /key /backup/onward-DATUM.archive.gz.age
```

Přihlašovací údaje, které byly k dispozici v cílové databázi, mají přednost před archivem. Účet bez nich nejde přihlásit starým heslem. Správce nastaví nové heslo konkrétnímu účtu přes `docker compose exec api node apps/api/src/cli/create-user.js --email uzivatel@example.cz` (heslo zadejte až do výzvy). Při obnově do oddělené databáze ověřte, že CLI míří do správného cíle. Všechna zařízení se přihlásí znovu. Volba `--to-db` pro zkoušku a příjem dešifrovaného archivu ze stdin dál fungují.

## Rozsah

- Větší účet lze stáhnout bez načtení celého souboru do paměti API. Možnost obnovit stejný soubor nad nynějším limitem importu zůstává samostatnou položkou TS34.
- Odhlášení bez dostupného serveru smaže místní data, ale nemůže potvrdit zrušení serverové relace. Aplikace stav zobrazuje a nenechá ho zaměnit za hotové odhlášení.
