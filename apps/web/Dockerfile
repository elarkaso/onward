# Web: Vite build → statické soubory servíruje Caddy (i reverse proxy na API).
FROM node:24-alpine@sha256:c20202e30389495313c0525dea9595a486ff2b09dda6bdf40bf95706e2498a54 AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY packages/domain/package.json packages/domain/
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
RUN npm ci --workspace apps/web --include-workspace-root
COPY tokens tokens
COPY scripts scripts
COPY packages/domain packages/domain
COPY apps/web apps/web
RUN npm run tokens && npm run build -w apps/web

FROM caddy:2-alpine@sha256:003a97808e781aa9f7e75cc2f43d34d461099031faf5e20faefb9f61126836f0
# TS10: Caddy neběží jako root. Binárka v oficiálním image má cap_net_bind_service (porty 80/443),
# stačí tedy uživatel s pevným UID/GID a vlastnictví /data (certifikáty, ACME účet) a /config.
# Pevné UID/GID, aby šlo jednorázově předat vlastnictví existujícímu svazku caddy-data
# (starý image běžel jako root): chown -R 10001:10001 /data.
# TS10: `apk upgrade` doplní opravené balíčky Alpine (busybox, openssl), které základní image ještě nemá.
RUN apk upgrade --no-cache \
  && apk add --no-cache curl \
  && addgroup -g 10001 -S caddy \
  && adduser -u 10001 -S -G caddy -H -h /nonexistent -s /sbin/nologin caddy \
  && chown -R caddy:caddy /data /config
COPY Caddyfile /etc/caddy/Caddyfile
COPY --from=build /app/apps/web/dist /srv
COPY --chmod=755 apps/web/entrypoint.sh /usr/local/bin/onward-web
USER caddy:caddy
ENTRYPOINT ["/usr/local/bin/onward-web"]
CMD ["caddy", "run", "--config", "/etc/caddy/Caddyfile", "--adapter", "caddyfile"]
