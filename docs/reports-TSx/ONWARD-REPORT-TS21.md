# Onward — report z implementace TS21

Verze 1.0 · 6. 12. 2026 · navazuje na `docs/TECHDEBT-AND-SECURITY.md` (v1.4) a report `ONWARD-REPORT-TS11-TS15.md` (kap. 9, kde byla chyba nalezena)

## 1. Shrnutí

| Položka | Co projekt / provoz dostal |
|---|---|
| **TS21** MongoDB po restartu kontejneru nenastartuje | `ops/mongo/entrypoint.sh` klíč z minulého startu před zápisem smaže. Služba `mongo` nastartuje i po restartu stejného kontejneru (restart hostitele nebo Dockeru, pád `mongod`, `docker compose restart`). Kontejner, který už se restartuje dokola, se po aktualizaci skriptu zotaví sám. |

| Kontrola | Výsledek |
|---|---|
| Reprodukce s původním skriptem | `docker compose restart mongo` → „cannot create /tmp/mongo-keyfile: Permission denied“, za 8 s 7 restartů, stav `restarting` |
| Zotavení | po nahrazení skriptu opraveným (bez dalšího zásahu) `running healthy`, další restart už nepřibyl |
| Dva restarty téhož kontejneru s opravou | oba `running healthy`, `RestartCount` 0, v logu žádné „Permission denied“, klíč má nové datum |
| shellcheck `ops/mongo/entrypoint.sh` | bez nálezů |

Healthcheck (`ops/mongo/healthcheck.js`) se přihlašuje jako `onward` a `backup`, takže `healthy` znamená, že `mongod` s klíčem běží a přihlášení funguje.

## 2. Příčina

Entrypoint (TS8) při každém startu odvodí klíč z hesla `root` a zapíše ho přesměrováním `>"$key"` do `/tmp/mongo-keyfile`. Potom mu dá vlastníka `mongodb` a práva 0400.

- `/tmp` patří k zapisovatelné vrstvě kontejneru. Restart stejného kontejneru ji nemaže, soubor z minulého startu tedy zůstane a patří uživateli `mongodb`.
- `/tmp` má sticky bit a je zapisovatelný pro všechny. Jádro s `fs.protected_regular` ≥ 1 (výchozí u systemd, na vývojovém počítači `2`) v takovém adresáři zakáže otevřít s `O_CREAT` soubor, který nepatří otevírajícímu ani vlastníkovi adresáře. Výjimka neplatí ani pro roota, `CAP_DAC_OVERRIDE` tu nepomůže. Sysctl platí pro celé jádro, tedy i uvnitř kontejneru.
- `set -eu` skript ukončí, kontejner skončí kódem 2 a `restart: unless-stopped` ho startuje dokola. `api` a `backup` čekají na zdravou `mongo`.

Nové vytvoření kontejneru (`docker compose up -d` po změně konfigurace, `--force-recreate`) začíná s prázdným `/tmp`. Proto se chyba neprojevila v testech TS8 ani v CI. Na vývojovém počítači ji našel až skript hlídání restartů z TS12 (59 restartů).

## 3. Oprava

```sh
key=/tmp/mongo-keyfile
rm -f "$key"
printf 'onward-mongo-keyfile:%s' "$(cat /run/secrets/mongo_root_password)" | sha256sum | cut -d' ' -f1 >"$key"
chown mongodb:mongodb "$key"
chmod 0400 "$key"
```

`protected_regular` hlídá jen otevření existujícího souboru. Smazat soubor v adresáři se sticky bitem root smí (`CAP_FOWNER`, Docker ho kontejneru dává ve výchozím stavu). Zápis pak vytvoří nový soubor, který patří rootovi, a `chown` s `chmod` proběhnou jako při prvním startu.

**Rozhodnutí:** položka nabízela i přesun souboru mimo `/tmp` (např. `/run`). V oficiálním image `mongo` ale `/run` není tmpfs, soubor by tam přežil restart stejně, jen bez sticky bitu. Na to, že restart soubor znovu vytvoří, by pak spoléhal jiný mechanismus jádra. `rm -f` řeší příčinu přímo, je to jeden řádek a cesta ke klíči v `compose.yaml` (`--keyFile /tmp/mongo-keyfile`) se nemění.

## 4. Postup aktualizace existující instance

1. `git pull`. Skript je do kontejneru připojený ze složky `ops/mongo` (`./ops/mongo:/ops/mongo:ro`), image se nemění.
2. Běžící `mongo` není potřeba restartovat, oprava se uplatní při příštím startu. Kontejner, který se restartuje dokola, ji použije hned při dalším pokusu a během několika sekund je `healthy`.

## 5. Omezení

- Automatický test chybí. Chyba vzniká jen při restartu stejného kontejneru, a Testcontainers (testy API) ani `npm run db:up` v CI kontejner nerestartují a entrypoint z `ops/mongo` nepoužívají. Ověřeno ručně (kap. 1). Ověřit restart v CI by měl smoke test produkčního stacku (TS16): `docker compose restart mongo` a `--wait` na `healthy`.
- Ostatní služby podobný soubor v `/tmp` nezapisují (`ops/backup` píše dočasný `--config` přes `mktemp` a po běhu ho maže).

## 6. Kudy do kódu

| Soubor | Obsah |
|---|---|
| `ops/mongo/entrypoint.sh` | TS21: `rm -f` před zápisem klíče |
