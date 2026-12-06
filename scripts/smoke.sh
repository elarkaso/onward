#!/bin/sh
# TS16: smoke test produkčního stacku. Sestaví image z Dockerfile, spustí `compose.yaml`
# (bez služby backup) jako samostatný projekt compose, založí účet přes CLI v image API,
# pustí Playwright proti https://localhost (playwright.smoke.config.js) a ověří, že MongoDB
# přežije restart téhož kontejneru (TS21). Nakonec stack i jeho svazky smaže.
#
#   npm run secrets && npm run smoke
#
# Potřebuje volné porty 80 a 443. SMOKE_KEEP=1 nechá stack běžet (ladění), jiný název
# projektu přes SMOKE_PROJECT. Vývojová databáze (`npm run db:up`, projekt `onward`) zůstane.
set -eu
cd "$(dirname "$0")/.."

project=${SMOKE_PROJECT:-onward-smoke}
export SMOKE_PROJECT="$project"
export SMOKE_EMAIL="${SMOKE_EMAIL:-smoke@onward.local}"
export SMOKE_PASSWORD="${SMOKE_PASSWORD:-smoke-onward-2026}"
export DOMAIN=localhost

dc() { docker compose -p "$project" "$@"; }

finish() {
  status=$?
  if [ "$status" -ne 0 ]; then
    echo "Smoke test selhal (kód $status), logy služeb:" >&2
    dc logs --tail 200 mongo api web >&2 || true
  fi
  if [ "${SMOKE_KEEP:-}" != 1 ]; then dc down --volumes --remove-orphans >/dev/null 2>&1 || true; fi
  exit "$status"
}
trap finish EXIT

# Healthcheck mongo zakládá uživatele (TS8), api čeká na zdravou mongo, web na zdravé api.
dc up --detach --build --wait --wait-timeout 300 mongo api web
dc exec -T api node apps/api/src/cli/create-user.js --email "$SMOKE_EMAIL" --password "$SMOKE_PASSWORD"

npx playwright test --config playwright.smoke.config.js

# TS21: restart stejného kontejneru (soubor s klíčem v /tmp zůstává) a znovu zdravý stack.
dc restart mongo
dc up --detach --wait --wait-timeout 120 mongo api web
test "$(curl -ksS https://localhost/api/health)" = '{"ok":true}'
echo 'Smoke test produkčního stacku prošel.'
