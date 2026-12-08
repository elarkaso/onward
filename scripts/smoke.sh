#!/bin/sh
# TS16: smoke test produkčního stacku. Sestaví image z Dockerfile, spustí `compose.yaml`
# jako samostatný projekt compose, založí účet přes CLI v image API, pustí Playwright proti
# https://localhost (playwright.smoke.config.js) a ověří, že MongoDB přežije restart téhož
# kontejneru (TS21). TS45: ověří i omezení kontejnerů (`docker inspect`, procesy uvnitř), pomalé
# požadavky v Caddy a službu backup bez root nad dočasnou složkou (záloha, obnova do kandidáta,
# příprava složky). TS44: dokumentovanou obnovu šifrovaného archivu ze stdin. Nakonec stack
# i jeho svazky smaže.
#
#   npm run secrets && npm run smoke
#
# Potřebuje volné porty 80 a 443. SMOKE_KEEP=1 nechá jedinečný stack běžet k ladění.
set -eu
cd "$(dirname "$0")/.."

if [ "${SMOKE_PROJECT+x}" ]; then
  echo 'SMOKE_PROJECT nelze zadat; smoke si vytváří vlastní Compose projekt.' >&2
  exit 1
fi

api_uid=$(id -u)
if [ "$api_uid" -eq 0 ]; then
  echo 'Spusťte smoke jako neprivilegovaný vlastník souborů z npm run secrets.' >&2
  exit 1
fi

project=onward-smoke-$(node --input-type=module -e 'import { randomBytes } from "node:crypto"; console.log(randomBytes(16).toString("hex"))')
email=${SMOKE_EMAIL:-smoke@onward.local}
password=${SMOKE_PASSWORD:-smoke-onward-2026}
unset SMOKE_EMAIL SMOKE_PASSWORD
export DOMAIN=localhost COOKIE_SECURE=true SESSION_COOKIE_MIGRATE_UNTIL='' COMPOSE_REMOVE_ORPHANS=false
export ONWARD_API_UID="$api_uid"

# TS45: kontejnery čtou secrets jako vlastník souborů (cap_drop ALL): jen on smí mít přístup.
for secret in secrets/session_key secrets/mongo_root_password secrets/mongo_api_password secrets/mongo_backup_password; do
  if [ "$(stat -c '%u %a' "$secret")" != "$api_uid 600" ]; then
    echo "$secret musí patřit uživateli $api_uid s právy 0600 (npm run secrets)." >&2
    exit 1
  fi
done

# TS45: izolace od provozu. Složka záloh je dočasná (ne ./backup), `env_file` služby backup
# (secrets/backup.env: rclone) se v override zahodí a proměnné pro kopii mimo server, šifrování
# a monitoring i meze zdrojů se z prostředí volajícího nepřebírají.
backup_dir=''
override=''
age_key=''
unset MONGO_MEM_LIMIT MONGO_CACHE_GB API_MEM_LIMIT API_TMPFS_SIZE ONWARD_DATABASE BACKUP_KEEP_DAYS
export BACKUP_AGE_RECIPIENTS='' BACKUP_RCLONE_REMOTE='' BACKUP_PING_URL=''
# Zkrácený limit těla požadavku v Caddy (ve výrobě 2 min), aby kontrola pomalého těla netrvala minuty.
export CADDY_READ_BODY_TIMEOUT=8s
dc() { docker compose --env-file /dev/null -f compose.yaml -f "$override" -p "$project" "$@"; }

check_empty() {
  resources=$(docker "$@")
  if [ -n "$resources" ]; then
    echo "Compose projekt $project už má prostředky; smoke nic nespustí ani nesmaže." >&2
    exit 1
  fi
}

# Kontrolovat i samostatné svazky a sítě, které mohou zůstat bez kontejneru.
label="label=com.docker.compose.project=$project"
check_empty ps -aq --filter "$label"
check_empty volume ls -q --filter "$label"
check_empty network ls -q --filter "$label"
# Compose může převzít i prostředky očekávaného názvu bez svého štítku.
check_empty volume ls -q --filter "name=${project}_"
check_empty network ls -q --filter "name=${project}_default"
check_empty image ls -q --filter "reference=${project}-*"
echo "Smoke Compose projekt: $project"

finish() {
  status=$?
  if [ "$status" -ne 0 ]; then
    echo "Smoke test selhal (kód $status), logy služeb:" >&2
    dc logs --tail 200 mongo api web >&2 || true
  fi
  if [ "${SMOKE_KEEP:-}" = 1 ]; then
    echo "Stack ponechán (složka záloh $backup_dir). Úklid: docker compose --env-file /dev/null -f compose.yaml -f $override -p $project down --volumes --rmi local"
  elif ! dc down --volumes --rmi local; then
    echo "Úklid Compose projektu $project selhal." >&2
    if [ "$status" -eq 0 ]; then status=1; fi
  fi
  # Soubory ve složce patří uživateli (backup-permissions); bez root nejde smazat cizí.
  if [ "${SMOKE_KEEP:-}" != 1 ]; then rm -rf "$backup_dir" "$override" "$age_key" || echo "Smazání $backup_dir selhalo." >&2; fi
  exit "$status"
}
trap finish EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

backup_dir=$(mktemp -d)
override=$(mktemp)
age_key=$(mktemp)
printf 'services:\n  backup:\n    env_file: !reset []\n' >"$override"
export ONWARD_BACKUP_DIR="$backup_dir"

# Healthcheck mongo zakládá uživatele (TS8), api čeká na zdravou mongo, web na zdravé api.
dc up --detach --build --wait --wait-timeout 300 mongo api web
printf '%s\n' "$password" |
  dc exec -T api node apps/api/src/cli/create-user.js --email "$email"

# TS45: služba backup bez root nad dočasnou složkou záloh (nikdy ./backup, secrets/backup.env,
# kopie mimo server ani monitoring). Čerstvá složka patří uživateli: backup-permissions nic nemění.
# Potom stav jako po aktualizaci: složka a archiv patří rootovi (zbytek po záloze z doby běhu
# jako root); backup-permissions je předá vlastníkovi secrets, ale odmítne (beze změny) cizí
# soubor i hardlink mezi záznamy.
prepare() { dc run --rm --no-deps -T backup-permissions; }
as_root() { dc run --rm --no-deps -T --cap-add DAC_OVERRIDE --entrypoint sh backup-permissions -ec "$1"; }
legacy=onward-1999-01-01T000000Z.archive.gz
prepare
test "$(stat -c '%u %a' "$backup_dir")" = "$api_uid 700"
as_root "echo legacy >/backup/$legacy && chmod 0600 /backup/$legacy && chown -R 0:0 /backup && chmod 0755 /backup"
test "$(stat -c %u "$backup_dir")" -eq 0 || { echo 'Příprava starého stavu složky záloh selhala.' >&2; exit 1; }
as_root "ln /backup/$legacy /backup/onward-1999-01-02T000000Z.archive.gz"
if prepare; then
  echo 'backup-permissions nesmí přijmout záznam s hardlinkem.' >&2
  exit 1
fi
test "$(stat -c %u "$backup_dir")" -eq 0
as_root 'rm /backup/onward-1999-01-02T000000Z.archive.gz && touch /backup/foreign.txt'
if prepare; then
  echo 'backup-permissions nesmí zasáhnout složku s cizím souborem.' >&2
  exit 1
fi
test "$(stat -c %u "$backup_dir")" -eq 0
as_root 'rm /backup/foreign.txt'
prepare
test "$(stat -c '%u %a' "$backup_dir")" = "$api_uid 700"
test "$(stat -c '%u %a' "$backup_dir/$legacy")" = "$api_uid 600"
dc run --rm --no-deps -T backup backup --once
archive=$(cd "$backup_dir" && ls onward-20*.archive.gz)
test "$(stat -c '%u %a' "$backup_dir/$archive")" = "$api_uid 600"
dc run --rm --no-deps -T backup backup-healthcheck
# Obnova (root heslo jen pro tento běh) do nové kandidátní databáze, také bez root.
restore() {
  dc run --rm --no-deps -T -v "$PWD/secrets/mongo_root_password:/run/secrets/mongo_root_password:ro" \
    -e MONGO_RESTORE_PASSWORD_FILE=/run/secrets/mongo_root_password backup restore "$@"
}
restore --to-db onward_smoke_restore "/backup/$archive"
# TS44: dokumentovaná obnova bez klíče na serveru. Šifrovaný archiv dešifruje `age` mimo
# obnovu a proud jde přes `docker compose run -T` do `restore -` (jen se jménem kandidáta
# na stdout). Neúplný proud skončí chybou a vlastního kandidáta smaže: stejné jméno pak projde.
dc run --rm --no-deps -T backup age-keygen >"$age_key"
dc run --rm --no-deps -T -e BACKUP_AGE_RECIPIENTS="$(sed -n 's/^# public key: //p' "$age_key")" \
  backup backup --once
encrypted=$(cd "$backup_dir" && ls onward-20*.archive.gz.age)
echo 'TS44: neúplný proud na stdin musí selhat (následující chyba obnovy je očekávaná).'
# Polovina archivu: archiv čerstvého stacku má jen pár kB.
half=$(($(stat -c %s "$backup_dir/$archive") / 2))
if head -c "$half" "$backup_dir/$archive" | restore --to-db onward_smoke_stdin -; then
  echo 'Obnova z neúplného proudu na stdin neměla projít.' >&2
  exit 1
fi
candidate=$(dc run --rm --no-deps -T -v "$age_key:/key:ro" backup age -d -i /key "/backup/$encrypted" |
  restore --to-db onward_smoke_stdin -)
test "$candidate" = onward_smoke_stdin
# Kontejnery backup a backup-permissions pro `docker inspect` ve smoke testu (nespouští se).
dc create --no-recreate backup backup-permissions

SMOKE_PROJECT="$project" SMOKE_EMAIL="$email" SMOKE_PASSWORD="$password" \
  npx playwright test --config playwright.smoke.config.js "$@"

# TS21: restart stejného kontejneru (soubor s klíčem v /tmp zůstává) a znovu zdravý stack.
dc restart mongo
dc up --detach --wait --wait-timeout 120 mongo api web
test "$(curl -ksS https://localhost/api/health)" = '{"ok":true}'
echo 'Smoke test produkčního stacku prošel.'
