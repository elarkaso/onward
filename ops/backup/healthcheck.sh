#!/usr/bin/env bash
# TS5: healthcheck služby `backup`. Zdravá = poslední úspěšná záloha (včetně kopie mimo server)
# není starší než BACKUP_MAX_AGE sekund (výchozí interval + 2 h). Značku `.last-success`
# zapisuje `backup` až po úspěchu všech kroků, takže stáří souboru se zálohou samo nestačí.
set -euo pipefail

marker="${BACKUP_DIR:-/backup}/.last-success"
max=${BACKUP_MAX_AGE:-$((${BACKUP_INTERVAL:-86400} + 7200))}

if [ ! -f "$marker" ]; then
  echo 'no successful backup yet'
  exit 1
fi
age=$(($(date +%s) - $(stat -c %Y "$marker")))
if [ "$age" -gt "$max" ]; then
  echo "last successful backup ${age}s ago (max ${max}s)"
  exit 1
fi
echo "last successful backup ${age}s ago"
