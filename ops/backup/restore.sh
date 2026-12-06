#!/usr/bin/env bash
# TS5: obnova zálohy ze služby `backup`.
#
#   restore [--identity FILE] [--from-db NAME] [--to-db NAME] ARCHIVE
#
#   ARCHIVE      onward-….archive.gz (nešifrovaný), onward-….archive.gz.age (šifrovaný,
#                potřebuje --identity) nebo `-` = nešifrovaný archiv ze stdin. Se stdin
#                soukromý klíč nemusí na server: `age -d -i key.txt … | … restore -`
#   --identity   soukromý klíč age (pár k BACKUP_AGE_RECIPIENTS)
#   --from-db    databáze v archivu (výchozí: databáze z MONGO_URL)
#   --to-db      kam obnovit (výchozí: --from-db); jiný název = zkouška obnovy vedle ostré DB
#
# Kolekce z archivu se v cílové databázi před obnovou smažou (--drop). Při obnově ostré
# databáze předem zastavit API: `docker compose stop api`.
# Přihlášení se neobnovují. Aktuální heslo zůstane jen účtu se stejným ID i e-mailem
# v cílové DB; u ostatních musí správce nastavit nové heslo přes user:create.
#
# Přihlášení (TS8): uživatel `backup` z MONGO_URL smí jen číst (role backup), obnova potřebuje
# práva obnovit data, zneplatnit relace a nahradit kolekci users. Proto se pro obnovu
# pod MONGO_RESTORE_USER (výchozí `root`) použije heslo ze souboru MONGO_RESTORE_PASSWORD_FILE,
# ne z příkazové řádky. Heslo root se do služby `backup` záměrně nepřipojuje trvale, jen
# pro jeden běh:
#
#   docker compose run --rm --no-deps \
#     -v ./secrets/mongo_root_password:/run/secrets/mongo_root_password:ro \
#     -e MONGO_RESTORE_PASSWORD_FILE=/run/secrets/mongo_root_password \
#     backup restore --identity /key.txt /backup/onward-….archive.gz.age
#
# Bez MONGO_RESTORE_PASSWORD_FILE se použije MONGO_URL tak, jak je.
set -Eeuo pipefail

: "${MONGO_URL:?MONGO_URL is required}"

usage() { awk 'NR > 1 && /^#/ { sub(/^# ?/, ""); print; next } NR > 1 { exit }' "$0" >&2; }

identity=''
from_db=''
to_db=''
while [ $# -gt 0 ]; do
  case "$1" in
    --identity) identity=$2 && shift 2 ;;
    --from-db) from_db=$2 && shift 2 ;;
    --to-db) to_db=$2 && shift 2 ;;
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
to_db=${to_db:-$from_db}
export RESTORE_SERVER_URL="$server_url" RESTORE_TARGET_DB="$to_db"
RESTORE_STAGING_USERS="restore_users_$(od -An -N16 -tx1 /dev/urandom | tr -d ' \n')"
export RESTORE_STAGING_USERS
auth_script="$(dirname "$0")/restore-auth.js"
trap 'rm -f "$cfg"; RESTORE_CLEANUP=1 mongosh --nodb --quiet --file "$auth_script" >/dev/null 2>&1 || true' EXIT

read_archive() {
  case "$archive" in
    -) cat ;;
    *.age)
      [ -n "$identity" ] || { echo 'restore: encrypted archive needs --identity' >&2; exit 2; }
      age -d -i "$identity" "$archive"
      ;;
    *) cat "$archive" ;;
  esac
}

# mongorestore vyhodnocuje poslední odpovídající pravidlo jako první: users vždy stranou.
read_archive | mongorestore --uri="$server_url" "${auth[@]}" --gzip --archive --drop --stopOnError \
  --nsInclude="$from_db.*" --nsExclude="$from_db.sessions" --nsExclude="$from_db.restore_users_*" \
  --nsFrom="$from_db.*" --nsTo="$to_db.*" \
  --nsFrom="$from_db.users" --nsTo="$to_db.$RESTORE_STAGING_USERS"
RESTORE_CLEANUP='' mongosh --nodb --quiet --file "$auth_script"
trap 'rm -f "$cfg"' EXIT
echo "restore: $archive → database $to_db" >&2
