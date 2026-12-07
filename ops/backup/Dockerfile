# TS5: záloha MongoDB. mongodump / mongorestore z oficiálního image (stejná verze jako
# server) + age (šifrování na veřejný klíč), rclone (kopie mimo server), curl (ping monitoringu).
FROM mongo:8.0@sha256:9441accde1ef1963cd2c03f8b375d0e68fd0eec1ee087fb5735a4a688023e4f4
RUN apt-get update \
  && apt-get install -y --no-install-recommends age rclone curl ca-certificates \
  && rm -rf /var/lib/apt/lists/*
COPY backup.sh /usr/local/bin/backup
COPY restore.sh /usr/local/bin/restore
COPY restore-auth.js /usr/local/bin/restore-auth.js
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
