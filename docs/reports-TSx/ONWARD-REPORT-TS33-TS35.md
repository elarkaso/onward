# Implementační report TS33–TS35

## TS33 · Opakování čekajících změn

Web ponechá ve frontě příkaz při ztrátě spojení, neúplné odpovědi a dočasných chybách HTTP (408, 429 a 5xx). Opakuje ho se stejným klíčem, dodrží `Retry-After` a pokračuje i po obnovení stránky. Běžné chyby jako neplatný vstup nebo konflikt opakovaně neposílá. Příkazy uložené před aktualizací nemají potvrzení a zachovávají původní režim opakování síťových chyb.

Zápis změny a uložení potvrzení jsou jedna transakce. Jestliže klient po zápisu nedostal odpověď, server vrátí původní identifikátor operace bez druhého provedení; web po doběhnutí fronty znovu načte dotčené projekty. Stejný klíč s jiným příkazem server odmítne. Potvrzení vyprší po 14 dnech a starý klíč ani potom nelze znovu provést.

## TS34 · Záloha většího účtu

Dialog **Import a export** stahuje úplnou zálohu `.jsonl`. Import přidává nové kopie, zachovává archiv, pořadí, hierarchii úkolů a nastavení projektů. Akci lze vrátit jako celek. Starší zálohy `.json` a import/export CSV zůstávají dostupné s původními limity.

API čte zálohu po záznamech. Ověřená data ukládá do dočasného souboru s omezeným přístupem a do databáze je zapisuje v dávkách v jedné transakci. V paměti nedrží celý soubor ani všechny poznámky. Limit cílového účtu platí dál; poškozený nebo neúplný soubor nevytvoří žádná data.

## TS35 · Veřejná doména

Název patří do `.env` vedle `compose.yaml`. Web bez platného názvu odmítne start, ale Compose lze dál použít pro vývojovou databázi nebo správu jiných služeb. Healthcheck ověřuje `/api/health` přes HTTPS s názvem a certifikátem nasazení; kontrolu certifikátu vynechá jen u výslovně nastaveného `localhost`. Po nasazení ověřte zvenku `curl --fail https://vaše-doména.cz/api/health`.
