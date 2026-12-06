#!/bin/sh
set -eu

# Compose musí umět načíst i samotné mongo pro vývoj. Rozhodnutí proto vynucuje web až při startu.
case "${DOMAIN:-}" in
  localhost) ;;
  ''|*[!a-zA-Z0-9.-]*)
    echo 'DOMAIN: set a DNS hostname in .env (localhost only for local use)' >&2
    exit 2
    ;;
  *)
    if ! printf '%s\n' "$DOMAIN" | awk -F. '
      NF < 2 || length($0) > 253 { exit 1 }
      { for (i = 1; i <= NF; i++) if (length($i) > 63 || $i !~ /^[A-Za-z0-9]([A-Za-z0-9-]*[A-Za-z0-9])?$/) exit 1 }
      $NF !~ /[A-Za-z]/ { exit 1 }
    '; then
      echo 'DOMAIN: set a DNS hostname in .env (localhost only for local use)' >&2
      exit 2
    fi
    ;;
esac

if [ "${1:-}" = healthcheck ]; then
  set -- --fail --silent --show-error --max-time 4 --noproxy '*' \
    --resolve "$DOMAIN:443:127.0.0.1" "https://$DOMAIN/api/health"
  if [ "$DOMAIN" = localhost ]; then set -- --insecure "$@"; fi
  response=$(curl "$@")
  test "$response" = '{"ok":true}'
  exit
fi

exec "$@"
