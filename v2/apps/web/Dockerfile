# syntax=docker/dockerfile:1
# Image du site de Ma compta (v2).
# À construire depuis le dossier v2/ :  docker build -f apps/web/Dockerfile .

FROM node:22-alpine AS base
WORKDIR /app

# ── dépendances ──
FROM base AS deps
COPY package.json package-lock.json .npmrc ./
COPY packages/engine/package.json packages/engine/
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
RUN npm ci --workspace @compta/engine --workspace @compta/web --include-workspace-root

# ── construction du moteur comptable (les écrans calculent avec lui) puis du site ──
FROM deps AS build
ENV NEXT_TELEMETRY_DISABLED=1
COPY tsconfig.base.json ./
COPY packages/engine packages/engine
COPY apps/web apps/web
RUN npm run build --workspace @compta/engine \
 && npm run build --workspace @compta/web

# ── image finale : seulement ce dont Next a besoin pour tourner ──
FROM base AS run
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    HOSTNAME=0.0.0.0 \
    PORT=3000
COPY --from=build --chown=node:node /app/apps/web/.next/standalone ./
COPY --from=build --chown=node:node /app/apps/web/.next/static ./apps/web/.next/static
COPY --from=build --chown=node:node /app/apps/web/public ./apps/web/public
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD wget -qO- http://127.0.0.1:3000/health || exit 1
CMD ["node", "apps/web/server.js"]
