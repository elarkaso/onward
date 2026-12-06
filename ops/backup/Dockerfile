# TS5: záloha MongoDB. mongodump / mongorestore z oficiálního image (stejná verze jako
# server) + age (šifrování na veřejný klíč), rclone (kopie mimo server), curl (ping monitoringu).
FROM mongo:9.0@sha256:f3ab7aaf2a3e69494655e418eb450569a0bb6a1a913c3dc624245a0000bfaf4b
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
CMD ["backup"]
