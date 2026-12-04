# Web: Vite build → statické soubory servíruje Caddy (i reverse proxy na API).
FROM node:24-alpine AS build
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

FROM caddy:2-alpine
COPY Caddyfile /etc/caddy/Caddyfile
COPY --from=build /app/apps/web/dist /srv
