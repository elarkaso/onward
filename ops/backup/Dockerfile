# TS5: záloha MongoDB. mongodump / mongorestore z oficiálního image (stejná verze jako
# server) + age (šifrování na veřejný klíč), rclone (kopie mimo server), curl (ping monitoringu).
FROM mongo:8.2@sha256:e0ce8c35124d4a9f9785532d1f268f39e9728ffa1cb38f46fa482436424c4bd3
# TS10: pryč je vše, co záloha nepoužívá a sken Trivy by v tom hlásil zranitelnosti: vstupní
# skript image `mongo` s pomocníky gosu a js-yaml (ENTRYPOINT níže je prázdný) a nástroje
# mimo mongodump / mongorestore.
RUN apt-get update \
  && apt-get install -y --no-install-recommends age rclone curl ca-certificates \
  && rm -rf /var/lib/apt/lists/* \
  && rm -rf /usr/local/bin/docker-entrypoint.sh /usr/local/bin/gosu /opt/js-yaml \
    /usr/bin/bsondump /usr/bin/mongoexport /usr/bin/mongofiles /usr/bin/mongoimport \
    /usr/bin/mongostat /usr/bin/mongotop
COPY backup.sh /usr/local/bin/backup
COPY restore.sh /usr/local/bin/restore
COPY restore-auth.js /usr/local/bin/restore-auth.js
COPY snapshot.js /usr/local/bin/backup-snapshot.js
COPY healthcheck.sh /usr/local/bin/backup-healthcheck
RUN chmod 0755 /usr/local/bin/backup /usr/local/bin/restore /usr/local/bin/backup-healthcheck
# Vstupní skript image `mongo` patří k mongod; tady se spouští přímo příkazy výše.
ENTRYPOINT []
# TS45: nikdy root. Compose (compose.yaml) dosadí UID vlastníka secrets (jen ten je smí číst);
# `mongodb` (UID 999) je výchozí pro `docker run` mimo Compose. Domov musí být zapisovatelný
# i u souborového systému jen pro čtení (mongosh, rclone): /tmp je tam tmpfs.
USER mongodb
ENV HOME=/tmp
CMD ["backup"]
