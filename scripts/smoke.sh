#!/bin/sh
# TS16: smoke test produkčního stacku. Sestaví image z Dockerfile, spustí `compose.yaml`
# (bez služby backup) jako samostatný projekt compose, založí účet přes CLI v image API,
# pustí Playwright proti https://localhost (playwright.smoke.config.js) a ověří, že MongoDB
# přežije restart téhož kontejneru (TS21). Nakonec stack i jeho svazky smaže.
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

dc() { docker compose --env-file /dev/null -f compose.yaml -p "$project" "$@"; }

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
    echo "Stack ponechán. Úklid: docker compose --env-file /dev/null -f compose.yaml -p $project down --volumes --rmi local"
  elif ! dc down --volumes --rmi local; then
    echo "Úklid Compose projektu $project selhal." >&2
    if [ "$status" -eq 0 ]; then status=1; fi
  fi
  exit "$status"
}
trap finish EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

# Healthcheck mongo zakládá uživatele (TS8), api čeká na zdravou mongo, web na zdravé api.
dc up --detach --build --wait --wait-timeout 300 mongo api web
printf '%s\n' "$password" |
  dc exec -T api node apps/api/src/cli/create-user.js --email "$email"

SMOKE_PROJECT="$project" SMOKE_EMAIL="$email" SMOKE_PASSWORD="$password" \
  npx playwright test --config playwright.smoke.config.js "$@"

# TS21: restart stejného kontejneru (soubor s klíčem v /tmp zůstává) a znovu zdravý stack.
dc restart mongo
dc up --detach --wait --wait-timeout 120 mongo api web
test "$(curl -ksS https://localhost/api/health)" = '{"ok":true}'
echo 'Smoke test produkčního stacku prošel.'
