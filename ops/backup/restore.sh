#!/usr/bin/env bash
# TS5/TS40: obnova zálohy ze služby `backup` do NOVÉ kandidátní databáze.
#
#   restore [--identity FILE] [--from-db NAME] [--to-db NAME]
#           [--credentials-from NAME] ARCHIVE
#
#   ARCHIVE      onward-….archive.gz (nešifrovaný), onward-….archive.gz.age (šifrovaný,
#                potřebuje --identity) nebo `-` = nešifrovaný archiv ze stdin. Se stdin
#                soukromý klíč nemusí na server: `age -d -i key.txt … | … restore -`
#   --identity   soukromý klíč age (pár k BACKUP_AGE_RECIPIENTS)
#   --from-db    databáze v archivu (výchozí: databáze z MONGO_URL)
#   --to-db      název NOVÉ kandidátní databáze. Musí být nová (bez kolekcí): obnova nikdy
#                nepřepíše ani neuvolní ostrou ani předchozí databázi, ani jinou existující.
#                Výchozí: onward_restore_<UTC čas>_<náhoda>. Jméno kandidáta se vypíše
#                jako jediný řádek na stdout, ostatní hlášky jdou na stderr.
#   --credentials-from
#                databáze, ze které se opíše AKTUÁLNÍ heslo účtům se stejným ID i e-mailem
#                (typicky ostrá databáze; jen se čte). Bez volby se nedědí žádná hesla: každý účet
#                musí dostat nové heslo přes user:create (zkouška obnovy vedle ostré DB).
#
# Postup (TS40): v kandidátu se obnoví a ověří celý archiv. Teprve potom skript skončí s kódem 0.
# Při jakékoli chybě (i neúplný proud na stdin) se smaže jen vlastní kandidát (poznaný podle
# značky vytvořené tímto během) a původní databáze zůstanou beze změny. Skript sám NIC nepřepíná:
# přepnutí API je výslovný krok správce (sdílená proměnná ONWARD_DATABASE v Compose, návrat
# = původní hodnota; předchozí databáze zůstává nedotčená).
# Přihlášení se neobnovují (TS22): žádné relace ani hashe z archivu; cookie z doby před TS7
# API od TS60 nepřijímá. Aktuální heslo dostane jen účet se stejným ID i e-mailem ve zdroji
# z --credentials-from; u ostatních musí správce nastavit nové heslo přes user:create.
#
# Přihlášení (TS8): uživatel `backup` z MONGO_URL smí jen číst (role backup), obnova potřebuje
# práva obnovit data a vytvářet databáze. Proto se pro obnovu pod MONGO_RESTORE_USER
# (výchozí `root`) použije heslo ze souboru MONGO_RESTORE_PASSWORD_FILE, ne z příkazové řádky.
# Heslo root se do služby `backup` záměrně nepřipojuje trvale, jen pro jeden běh:
#
#   docker compose run --rm --no-deps \
#     -v ./secrets/mongo_root_password:/run/secrets/mongo_root_password:ro \
#     -v ./onward-backup.key:/key.txt:ro \
#     -e MONGO_RESTORE_PASSWORD_FILE=/run/secrets/mongo_root_password \
#     backup restore --identity /key.txt --credentials-from onward \
#       --to-db onward_r1 /backup/onward-….archive.gz.age
#
# Bez MONGO_RESTORE_PASSWORD_FILE se použije MONGO_URL tak, jak je.
set -Eeuo pipefail

: "${MONGO_URL:?MONGO_URL is required}"

usage() { awk 'NR > 1 && /^#/ { sub(/^# ?/, ""); print; next } NR > 1 { exit }' "$0" >&2; }

umask 077

identity=''
from_db=''
to_db=''
credentials_from=''
while [ $# -gt 0 ]; do
  case "$1" in
    --identity) identity=${2:?--identity needs a value} && shift 2 ;;
    --from-db) from_db=${2:?--from-db needs a value} && shift 2 ;;
    --to-db) to_db=${2:?--to-db needs a value} && shift 2 ;;
    --credentials-from) credentials_from=${2:?--credentials-from needs a value} && shift 2 ;;
    -h | --help) usage && exit 0 ;;
    -) break ;;
    -*) usage && exit 2 ;;
    *) break ;;
  esac
done
[ $# -eq 1 ] || { usage; exit 2; }
archive=$1

auth=()
cfg=''
done_ok=''
trap 'rm -f "$cfg"' EXIT
base_url=$MONGO_URL
if [ -n "${MONGO_RESTORE_PASSWORD_FILE:-}" ]; then
  # Uživatel z MONGO_URL (i s heslem) se nahradí obnovovacím; heslo jen v souboru 0600.
  base_url=$(sed -E "s#^([a-z+]+://)([^/?@]*@)?#\1${MONGO_RESTORE_USER:-root}@#" <<<"$MONGO_URL")
  cfg=$(mktemp)
  password=$(<"$MONGO_RESTORE_PASSWORD_FILE")
  printf "password: '%s'\n" "${password//\'/\'\'}" >"$cfg"
  auth=(--config="$cfg")
elif [[ $MONGO_URL =~ ^[a-z+]+://[^/?@:]+@ ]]; then
  # Jinak by se mongorestore dotazoval na heslo na terminálu.
  echo 'restore: MONGO_URL has a user without password; set MONGO_RESTORE_PASSWORD_FILE (restore --help)' >&2
  exit 2
fi

# mongodb://host:port/onward?opts → databáze `onward`, server `mongodb://host:port/?opts`
db_in_url=$(sed -E 's#^[a-z+]+://[^/]*/?([^?]*).*#\1#' <<<"$MONGO_URL")
server_url=$(sed -E 's#^([a-z+]+://[^/?]*)/?[^?]*#\1/#' <<<"$base_url")
from_db=${from_db:-${db_in_url:-onward}}
to_db=${to_db:-onward_restore_$(date -u +%Y%m%dT%H%M%SZ)_$(od -An -N3 -tx1 /dev/urandom | tr -d ' \n')}

valid_db() { [[ $1 =~ ^[A-Za-z0-9_-]{1,63}$ && $1 != admin && $1 != local && $1 != config ]]; }
for name in "$from_db" "$to_db" ${credentials_from:+"$credentials_from"}; do
  valid_db "$name" || { echo "restore: invalid database name '$name'" >&2; exit 2; }
done
active_db=${db_in_url:-onward}
if [ "${active_db,,}" = "${to_db,,}" ]; then
  echo 'restore: --to-db must not be the active database from MONGO_URL' >&2
  exit 2
fi
[ -z "$credentials_from" ] || [ "$credentials_from" != "$to_db" ] ||
  { echo 'restore: --credentials-from must not be the candidate database' >&2; exit 2; }
if [ "$archive" != - ] && [ ! -r "$archive" ]; then
  echo "restore: cannot read $archive" >&2
  exit 2
fi
if [[ $archive == *.age && -z $identity ]]; then
  echo 'restore: encrypted archive needs --identity' >&2
  exit 2
fi

token=$(od -An -N16 -tx1 /dev/urandom | tr -d ' \n')
RESTORE_STAGING_USERS="restore_users_$token"
export RESTORE_SERVER_URL="$server_url" RESTORE_TARGET_DB="$to_db" RESTORE_TOKEN="$token" \
  RESTORE_STAGING_USERS RESTORE_CREDENTIALS_DB="$credentials_from"
auth_script="$(dirname "$0")/restore-auth.js"
step() { RESTORE_MODE=$1 mongosh --nodb --quiet --file "$auth_script"; }

# Smaže jen kandidáta se značkou tohoto běhu; cizí / už existující databáze se nikdy nedotkne.
cleanup() {
  local status=$?
  if [ -z "$done_ok" ]; then
    step cleanup >&2 || echo "restore: WARNING: could not remove candidate database $to_db" >&2
    echo "restore: FAILED; own candidate database $to_db removed if it was created, no existing database changed" >&2
  fi
  rm -f "$cfg"
  return "$status"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

read_archive() {
  case "$archive" in
    -) cat ;;
    *.age) age -d -i "$identity" "$archive" ;;
    *) cat "$archive" ;;
  esac
}

# Kandidát musí být nový; vznikne značka vlastnictví (selže, pokud mezitím vznikl jinde).
step prepare >&2

# mongorestore vyhodnocuje poslední odpovídající pravidlo jako první: users vždy stranou.
# Bez --drop: kandidát je prázdný, nic se nenahrazuje.
read_archive | mongorestore --uri="$server_url" "${auth[@]}" --gzip --archive --stopOnError \
  --nsInclude="$from_db.*" --nsExclude="$from_db.sessions" --nsExclude="$from_db.restore_users_*" \
  --nsExclude="$from_db.restore_candidate" \
  --nsFrom="$from_db.*" --nsTo="$to_db.*" \
  --nsFrom="$from_db.users" --nsTo="$to_db.$RESTORE_STAGING_USERS" >&2
step finalize >&2
done_ok=1
echo "restore: $archive → candidate database $to_db (not active; switch the API explicitly)" >&2
echo "$to_db"
