# API: Node.js bez build kroku, jen produkční závislosti.
FROM node:24-alpine@sha256:c20202e30389495313c0525dea9595a486ff2b09dda6bdf40bf95706e2498a54
WORKDIR /app
ENV NODE_ENV=production
COPY package.json package-lock.json ./
COPY packages/domain/package.json packages/domain/
COPY apps/api/package.json apps/api/
RUN npm ci --omit=dev --workspace apps/api --include-workspace-root=false
COPY packages/domain packages/domain
COPY apps/api/src apps/api/src
USER node
EXPOSE 3000
CMD ["node", "apps/api/src/server.js"]
