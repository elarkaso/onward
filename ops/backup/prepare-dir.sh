#!/bin/sh
# TS45: jednorázová příprava složky záloh pro službu `backup-permissions` (compose.yaml).
#
#   prepare-dir.sh UID:GID [DIR]       DIR je /backup (mount ${ONWARD_BACKUP_DIR})
#
# Služba `backup` už neběží jako root, ale pod UID vlastníka secrets. Složka, kterou Docker
# vytvořil jako root, a archivy z doby, kdy záloha běžela jako root, proto musí přejít na
# tohoto uživatele. Skript běží jako root jen s capability CHOWN, a proto je schválně úzký.
#
# Hranice důvěry: složka patří správci hostitele. Skript věří jen složce, kterou vlastní root
# a nemá právo zápisu pro skupinu ani ostatní (`ONWARD_BACKUP_DIR` ukazuje na složku, kterou
# spravuje správce). Nikdo jiný do ní mezi kontrolou a změnou nezapíše.
#
#   1. Složka už patří UID:GID (typicky po přechodu nebo čerstvá složka vytvořená tímto
#      uživatelem): nedělá se NIC, žádný soubor se nemění.
#   2. Jinak musí složka být skutečná složka (ne symlink), patřit roota a nemít zápis pro
#      skupinu ani ostatní, jinak chyba.
#   3. Před jakoukoli změnou se zkontroluje obsah. Dovolené jsou jen soubory přímo ve složce,
#      které mají právě jeden odkaz (žádný hardlink na cizí soubor), patří rootovi nebo cílovému
#      uživateli a jmenují se `onward-*.archive.gz[.age]`, `.partial-onward-*` nebo
#      `.last-success`. Cokoli jiného (jiný soubor, podsložka, symlink, hardlink, vnořený mount
#      i mount jednoho souboru podle /proc/self/mountinfo) = chyba a nulová změna.
#   4. Mění se jen vlastník těchto souborů (stejné podmínky ve výběru jako v kontrole, `-xdev`,
#      `chown -h`) a nakonec vlastník složky a její režim 0700. Složka se předává až naposled,
#      takže přerušený přechod lze spustit znovu. Nic není rekurzivní.
set -eu

owner=${1:?usage: prepare-dir.sh UID:GID [DIR]}
dir=${2:-/backup}
mountinfo=${PREPARE_DIR_MOUNTINFO:-/proc/self/mountinfo} # jen testy
case $owner in
  [0-9]*:[0-9]*) ;;
  *) echo "prepare-dir: owner must be numeric UID:GID, got '$owner'" >&2; exit 2 ;;
esac
uid=${owner%%:*}

fail() { echo "prepare-dir: $*" >&2; exit 1; }

[ -d "$dir" ] && [ ! -L "$dir" ] || fail "$dir is not a directory"
# Jedno volání `stat` pro vlastníka i režim; výstup jsou dvě čísla a rozdělení na slova je záměr.
# shellcheck disable=SC2046
set -- $(stat -c '%u %a' "$dir")
dir_uid=$1
dir_mode=$2

# 1. Už předáno: nic nedělat.
if [ "$dir_uid" = "$uid" ]; then
  exit 0
fi

# 2. Důvěryhodná složka.
[ "$dir_uid" = 0 ] || fail "$dir is owned by uid $dir_uid, not root or $uid; nothing changed"
[ $((0$dir_mode & 022)) -eq 0 ] || fail "$dir is writable by group or others (mode $dir_mode); nothing changed"

# 3. Kontrola obsahu. Výběr záznamů zálohy je stejný pro kontrolu i změnu.
records() {
  find "$dir" -xdev -mindepth 1 -maxdepth 1 -type f -links 1 \( -uid 0 -o -uid "$uid" \) \( \
    -name 'onward-*.archive.gz' -o -name 'onward-*.archive.gz.age' \
    -o -name '.partial-onward-*' -o -name '.last-success' \) "$@"
}
entries=$(find "$dir" -xdev -mindepth 1 -maxdepth 1 -print0 | tr -dc '\0' | wc -c)
accepted=$(records -print0 | tr -dc '\0' | wc -c)
if [ "$entries" -ne "$accepted" ]; then
  fail "$dir contains entries that are not single-link backup records; nothing changed:
$(find "$dir" -xdev -mindepth 1 -maxdepth 1 -print)"
fi

# Vnořený mount (i jednoho souboru) není poznat podle `-xdev`; mountinfo ho ukáže.
if awk -v d="$dir/" 'index($5, d) == 1 { found = 1 } END { exit !found }' "$mountinfo"; then
  fail "$dir contains a nested mount; nothing changed"
fi

# 4. Změna.
records -exec chown -h "$owner" {} +
chmod 0700 "$dir"
chown -h "$owner" "$dir"
