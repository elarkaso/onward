#!/bin/sh
# TS8: vstup služby `mongo` v compose.yaml. Přístupová práva i replica set vyžadují `--keyFile`,
# i když má set jediný uzel (členové se jím ověřují mezi sebou, uzel samotný ho nepoužívá).
# Klíč se tu odvodí z hesla uživatele `root` při každém startu: nic se neukládá do datového
# svazku a nic se nepřidává do repozitáře. Soubor musí patřit uživateli mongodb a nesmí být
# čitelný pro ostatní, což u Docker secretu (bind mount souboru z hostitele) neplatí → kopie.
set -eu
umask 077

key=/tmp/mongo-keyfile
printf 'onward-mongo-keyfile:%s' "$(cat /run/secrets/mongo_root_password)" | sha256sum | cut -d' ' -f1 >"$key"
chown mongodb:mongodb "$key"
chmod 0400 "$key"

# Oficiální vstup image: opraví vlastnictví /data/db a pustí mongod jako uživatel mongodb.
exec docker-entrypoint.sh "$@"
