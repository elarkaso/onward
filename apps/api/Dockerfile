# API: Node.js bez build kroku, jen produkční závislosti.
FROM node:24-alpine@sha256:deb5d6677935319519001805859a80efb24b45a7e9e291f574809f3b938eba6f
WORKDIR /app
ENV NODE_ENV=production
COPY package.json package-lock.json ./
COPY packages/domain/package.json packages/domain/
COPY apps/api/package.json apps/api/
# TS10: správci balíčků (npm, npx, corepack, yarn) se za běhu nepoužívají (vše spouští `node`),
# jejich závislosti (např. tar v npm) by jen přidávaly nálezy skenu Trivy.
RUN npm ci --omit=dev --workspace apps/api --include-workspace-root=false \
  && rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack /opt/yarn-* \
    /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack /usr/local/bin/yarn /usr/local/bin/yarnpkg \
    /root/.npm
COPY packages/domain packages/domain
COPY apps/api/src apps/api/src
USER node
EXPOSE 3000
CMD ["node", "apps/api/src/server.js"]
