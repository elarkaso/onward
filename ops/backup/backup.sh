#!/usr/bin/env bash
# TS5: záloha MongoDB (služba `backup` v compose.yaml).
#
#   backup          smyčka: záloha hned po startu, potom každých BACKUP_INTERVAL s
#                   (po selhání znovu za BACKUP_RETRY_INTERVAL s)
#   backup --once   jedna záloha; kód 0 = úspěch
#
# Jedna záloha:
#   1. mongodump --gzip --archive → age (je-li BACKUP_AGE_RECIPIENTS) → $BACKUP_DIR/onward-<UTC>.archive.gz[.age]
#      přes dočasný soubor: neúplný archiv nikdy nevypadá jako záloha
#      TS43: archiv platí, jen když se databáze během čtení nezměnila (oplog, backup-snapshot.js);
#      jinak se čtení zopakuje za BACKUP_SNAPSHOT_RETRY_DELAY s (výchozí 30), nejvýš
#      BACKUP_SNAPSHOT_ATTEMPTS pokusů (výchozí 5), potom běh selže
#   2. kopie mimo server (rclone), je-li BACKUP_RCLONE_REMOTE; jen šifrované archivy
#   3. teprve po úspěchu smazat archivy starší než BACKUP_KEEP_DAYS (lokálně i vzdáleně),
#      takže opakované selhání nesmaže poslední dobré zálohy
#   4. značka $BACKUP_DIR/.last-success (backup-healthcheck) a ping BACKUP_PING_URL
#      (healthchecks.io a podobné: `<url>/start`, `<url>`, `<url>/fail`)
#
# Oprávnění (TS38): umask 077, složka 0700, rozpracované i hotové soubory (a při každém běhu
# i starší archivy) 0600, i když záloha není šifrovaná. Složku, kterou nejde zabezpečit,
# záloha nepoužije.
#
# Přihlášení (TS8): MONGO_URL s uživatelem `backup` bez hesla + MONGO_PASSWORD_FILE (Docker secret).
# Heslo jde do mongodump přes dočasný konfigurační soubor 0600, ne přes příkazovou řádku
# (ta je vidět v `ps`). MONGO_URL s heslem uvnitř (bez MONGO_PASSWORD_FILE) funguje také.
set -Eeuo pipefail
umask 077

: "${MONGO_URL:?MONGO_URL is required}"
DIR=${BACKUP_DIR:-/backup}
KEEP_DAYS=${BACKUP_KEEP_DAYS:-14}
INTERVAL=${BACKUP_INTERVAL:-86400}
RETRY=${BACKUP_RETRY_INTERVAL:-3600}
RECIPIENTS=${BACKUP_AGE_RECIPIENTS:-}
REMOTE=${BACKUP_RCLONE_REMOTE:-}
PRUNE_REMOTE=${BACKUP_RCLONE_PRUNE:-true}
PING=${BACKUP_PING_URL:-}
ATTEMPTS=${BACKUP_SNAPSHOT_ATTEMPTS:-5}
DELAY=${BACKUP_SNAPSHOT_RETRY_DELAY:-30}

log() { printf '%s backup: %s\n' "$(date -u +%FT%TZ)" "$*" >&2; }

# Stejné meze jako API (TS27): rclone převádí dny do časové hodnoty s omezeným rozsahem.
if [[ ! $KEEP_DAYS =~ ^[1-9][0-9]{0,5}$ ]] || (( KEEP_DAYS > 106751 )); then
  log 'BACKUP_KEEP_DAYS must be a decimal integer between 1 and 106751'
  exit 2
fi
if [[ ! $ATTEMPTS =~ ^[1-9][0-9]?$ ]]; then
  log 'BACKUP_SNAPSHOT_ATTEMPTS must be a decimal integer between 1 and 99'
  exit 2
fi
if [[ ! $DELAY =~ ^(0|[1-9][0-9]{0,3})$ ]]; then
  log 'BACKUP_SNAPSHOT_RETRY_DELAY must be a decimal integer between 0 and 9999'
  exit 2
fi

ping_monitor() {
  [ -n "$PING" ] || return 0
  curl -fsS -m 10 --retry 3 -o /dev/null "$PING$1" || log "ping $PING$1 failed"
}

# TS43: SNAPSHOT_MODE mark | check (ops/backup/snapshot.js), heslo ze souboru jako u mongodump.
# Výsledek je řádek `snapshot: …`; mongosh může na stdout vypsat i vlastní varování.
# Bez zděděné pasti ERR: selhání v `$(…)` ohlásí až volající, jednou.
snapshot() {
  trap - ERR
  SNAPSHOT_MODE=$1 SNAPSHOT_SINCE=${2:-} mongosh --nodb --quiet --norc \
    --file "$(dirname "$0")/backup-snapshot.js" | sed -n 's/^snapshot: //p'
}

once() {
  local stamp name args=() key auth=() password attempt since changes
  tmp=''
  cfg=''
  trap 'rm -f "$tmp" "$cfg"' EXIT
  trap 'log "FAILED (line $LINENO)"; ping_monitor /fail' ERR
  ping_monitor /start

  # TS45: záloha neběží jako root. Složka (i starší archivy z doby běhu jako root) musí patřit
  # našemu UID, jinak `chmod` níž selže nesrozumitelně; nejdřív srozumitelná zpráva.
  if [ -e "$DIR" ] && [ ! -O "$DIR" ]; then
    log "$DIR is not owned by uid $(id -u); run once: docker compose run --rm backup-permissions"
    false
  fi

  # TS38: soukromá složka i soubory dřív, než vznikne první bajt zálohy.
  mkdir -p "$DIR"
  chmod 0700 "$DIR"
  find "$DIR" -maxdepth 1 -type f \( -name 'onward-*' -o -name '.partial-*' -o -name '.last-success' \) \
    -exec chmod 0600 {} +

  stamp=$(date -u +%Y-%m-%dT%H%M%SZ)
  name="onward-$stamp.archive.gz"
  if [ -n "$RECIPIENTS" ]; then
    name="$name.age"
    for key in ${RECIPIENTS//,/ }; do args+=(-r "$key"); done
  fi

  if [ -n "${MONGO_PASSWORD_FILE:-}" ]; then
    cfg=$(mktemp) # 0600
    password=$(<"$MONGO_PASSWORD_FILE")
    printf "password: '%s'\n" "${password//\'/\'\'}" >"$cfg"
    auth=(--config="$cfg")
  fi
  tmp=$(mktemp "$DIR/.partial-$name.XXXXXXXX")

  [ -n "$RECIPIENTS" ] || log "WARNING: archive is not encrypted (set BACKUP_AGE_RECIPIENTS)"

  for ((attempt = 1; ; attempt++)); do
    since=$(snapshot mark)
    if [ -n "$RECIPIENTS" ]; then
      mongodump --uri="$MONGO_URL" "${auth[@]}" --gzip --archive --quiet | age "${args[@]}" >"$tmp"
    else
      mongodump --uri="$MONGO_URL" "${auth[@]}" --gzip --archive --quiet >"$tmp"
    fi
    changes=$(snapshot check "$since")
    [ "$changes" != 0 ] || break
    if ((attempt >= ATTEMPTS)); then
      log "database changed during each of $ATTEMPTS dumps; no consistent snapshot"
      false
    fi
    log "database changed during dump ($changes writes), attempt $((attempt + 1))/$ATTEMPTS in ${DELAY}s"
    sleep "$DELAY"
  done
  mv -fT "$tmp" "$DIR/$name"

  if [ -n "$REMOTE" ]; then
    rclone copyto --quiet "$DIR/$name" "$REMOTE/$name"
  fi

  # -mmin: přesně KEEP_DAYS × 24 h (find -mtime zaokrouhluje na celé dny dolů).
  find "$DIR" -maxdepth 1 -type f -name 'onward-*' -mmin +$((KEEP_DAYS * 1440)) -delete
  if [ -n "$REMOTE" ] && [ "$PRUNE_REMOTE" = true ]; then
    rclone delete --quiet --min-age "${KEEP_DAYS}d" --include 'onward-*' "$REMOTE"
  fi

  touch "$DIR/.last-success"
  log "ok $name ($(du -h "$DIR/$name" | cut -f1))${REMOTE:+, copied to $REMOTE}"
  ping_monitor ''
}

if [ -n "$REMOTE" ] && [ -z "$RECIPIENTS" ]; then
  log 'BACKUP_RCLONE_REMOTE needs BACKUP_AGE_RECIPIENTS: unencrypted archives never leave the server'
  exit 1
fi

case "${1:-}" in
  --once) once ;;
  '')
    while true; do
      # Samostatný proces: `set -e` uvnitř funkce volané z `if` neplatí.
      if "$0" --once; then sleep "$INTERVAL"; else
        log "retry in ${RETRY}s"
        sleep "$RETRY"
      fi
    done
    ;;
  *)
    echo "usage: backup [--once]" >&2
    exit 2
    ;;
esac
