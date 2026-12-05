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
set -Eeuo pipefail

: "${MONGO_URL:?MONGO_URL is required}"

usage() { sed -n '2,15p' "$0" | sed 's/^# \{0,1\}//' >&2; }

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

# mongodb://host:port/onward?opts → databáze `onward`, server `mongodb://host:port/?opts`
db_in_url=$(sed -E 's#^[a-z+]+://[^/]*/?([^?]*).*#\1#' <<<"$MONGO_URL")
server_url=$(sed -E 's#^([a-z+]+://[^/?]*)/?[^?]*#\1/#' <<<"$MONGO_URL")
from_db=${from_db:-${db_in_url:-onward}}
to_db=${to_db:-$from_db}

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

read_archive | mongorestore --uri="$server_url" --gzip --archive --drop --stopOnError --quiet \
  --nsInclude="$from_db.*" --nsFrom="$from_db.*" --nsTo="$to_db.*"
echo "restore: $archive → database $to_db" >&2
