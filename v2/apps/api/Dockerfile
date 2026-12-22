# syntax=docker/dockerfile:1
# Image de l'API de Ma compta (v2).
# À construire depuis le dossier v2/ :  docker build -f apps/api/Dockerfile .

FROM node:22-alpine AS base
WORKDIR /app
# openssl : demandé par Prisma sur Alpine
RUN apk add --no-cache openssl

# ── toutes les dépendances, pour construire ──
FROM base AS deps
COPY package.json package-lock.json .npmrc ./
COPY packages/engine/package.json packages/engine/
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
RUN npm ci --workspace @compta/engine --workspace @compta/api --include-workspace-root

# ── construction du moteur puis de l'API ──
FROM deps AS build
COPY tsconfig.base.json ./
COPY packages/engine packages/engine
COPY apps/api apps/api
RUN npm run build --workspace @compta/engine \
 && npm run db:generate --workspace @compta/api \
 && npm run build --workspace @compta/api

# ── dépendances d'exécution seulement ──
FROM base AS prod-deps
COPY package.json package-lock.json .npmrc ./
COPY packages/engine/package.json packages/engine/
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
RUN npm ci --workspace @compta/engine --workspace @compta/api --omit=dev
COPY apps/api/prisma apps/api/prisma
RUN npm run db:generate --workspace @compta/api

# ── image finale ──
FROM base AS run
ENV NODE_ENV=production \
    PORT=3001
# lecture des justificatifs, comme en v1 : OCR (français et anglais), PDF, images
RUN apk add --no-cache tesseract-ocr tesseract-ocr-data-fra tesseract-ocr-data-eng poppler-utils \
      imagemagick imagemagick-jpeg imagemagick-heic imagemagick-webp \
 && mkdir -p /data && chown -R node:node /data
COPY --from=prod-deps /app/package.json ./package.json
COPY --from=prod-deps /app/node_modules ./node_modules
COPY --from=build /app/packages/engine/package.json ./packages/engine/package.json
COPY --from=build /app/packages/engine/dist ./packages/engine/dist
COPY --from=build /app/apps/api/package.json ./apps/api/package.json
COPY --from=build /app/apps/api/dist ./apps/api/dist
COPY apps/api/prisma ./apps/api/prisma
COPY apps/api/docker-entrypoint.sh ./apps/api/docker-entrypoint.sh
WORKDIR /app/apps/api
USER node
EXPOSE 3001
# fichiers déposés : hors de l'image et hors du dossier web
VOLUME ["/data"]
HEALTHCHECK --interval=30s --timeout=5s --start-period=40s --retries=3 \
  CMD wget -qO- http://127.0.0.1:3001/health || exit 1
CMD ["./docker-entrypoint.sh"]
