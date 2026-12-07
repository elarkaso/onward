#!/bin/sh
# TS12: hlídání kontejnerů stacku. `restart: unless-stopped` spadlou službu tiše spustí znovu,
# takže opakované pády nejsou vidět. Skript běží na hostiteli z cronu, např. každých 5 minut:
#
#   */5 * * * * cd /srv/onward && MONITOR_PING_URL=https://hc-ping.com/… ops/monitor/check.sh
#
# Ohlásí:
# - restart od minulého běhu (RestartCount kontejneru; minulý stav v MONITOR_STATE),
# - kontejner, který neběží (exited, restarting, …); jednorázová služba bez restartu (`restart: "no"`,
#   např. `backup-permissions`), která skončila kódem 0, je v pořádku,
# - healthcheck ve stavu unhealthy.
#
# Výpis jde na stdout (cron ho pošle e-mailem). S MONITOR_PING_URL navíc ping monitoringu ve
# stylu healthchecks.io: `<url>` = v pořádku, `<url>/fail` s popisem v těle. Když skript
# neběží vůbec, ozve se monitoring sám (chybějící ping).
# Konec: 0 = v pořádku, 1 = problém, 2 = Docker nedostupný. Další compose soubory přes COMPOSE_FILE.
set -eu

state_file=${MONITOR_STATE:-${XDG_STATE_HOME:-$HOME/.local/state}/onward-monitor}
ping_url=${MONITOR_PING_URL:-}

ping() {
  [ -n "$ping_url" ] || return 0
  curl -fsS -m 10 --retry 3 -o /dev/null --data-raw "$2" "$ping_url$1" ||
    echo "Ping monitoringu selhal: $ping_url$1" >&2
}

if ! ids=$(docker compose ps --all --quiet); then
  echo 'docker compose ps selhal (Docker neběží, nebo skript neběží v adresáři stacku)' >&2
  ping /fail 'monitor: docker compose ps selhal'
  exit 2
fi

previous=''
[ -f "$state_file" ] && previous=$(cat "$state_file")
current=''
problems=''
[ -n "$ids" ] || problems='žádné kontejnery: stack neběží
'

for id in $ids; do
  # `index`: kontejner bez healthchecku nemá klíč Health (přímý přístup by skončil chybou).
  info=$(docker inspect --format \
    '{{.Id}} {{.RestartCount}} {{.State.Status}} {{with index .State "Health"}}{{.Status}}{{else}}-{{end}} {{.State.ExitCode}} {{or .HostConfig.RestartPolicy.Name "no"}} {{index .Config.Labels "com.docker.compose.service"}}' \
    "$id")
  # shellcheck disable=SC2086 # záměrné rozdělení na pole
  set -- $info
  cid=$1 count=$2 status=$3 health=$4 exitcode=$5 restart=$6 service=${7:-$1}
  current="$current$cid $count
"
  before=$(printf '%s\n' "$previous" | awk -v id="$cid" '$1 == id { print $2 }')
  if [ -z "$before" ] && [ "$count" -gt 0 ]; then
    # Kontejner vidí skript poprvé (nový stav nebo po `docker compose up`).
    problems="$problems$service: $count× restart od vytvoření kontejneru
"
  elif [ -n "$before" ] && [ "$count" -gt "$before" ]; then
    problems="$problems$service: $((count - before))× restart od minulé kontroly (celkem $count)
"
  fi
  if [ "$status" = exited ] && [ "$exitcode" = 0 ] && [ "$restart" = no ]; then
    : # dokončená jednorázová služba
  elif [ "$status" != running ]; then
    problems="$problems$service: stav $status
"
  fi
  # Healthcheck zastaveného kontejneru je starý údaj, rozhoduje stav výše.
  if [ "$status" = running ] && [ "$health" = unhealthy ]; then
    problems="$problems$service: healthcheck unhealthy
"
  fi
done

mkdir -p "$(dirname "$state_file")"
printf '%s' "$current" >"$state_file"

if [ -n "$problems" ]; then
  printf 'Onward: problém s kontejnery\n%s' "$problems"
  echo 'Podrobnosti: docker compose ps; docker compose logs --tail 200 <služba>'
  ping /fail "$problems"
  exit 1
fi
ping '' 'ok'
