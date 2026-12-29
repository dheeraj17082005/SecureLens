# syntax=docker/dockerfile:1.7
# Multi-stage production Dockerfile for SecureLens API & Prisma Migrator.
# Uses Debian Bookworm Slim for reliable ARM64/AMD64 compatibility with argon2 & Prisma OpenSSL.

FROM node:22-bookworm-slim AS base
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1

# 1. Install full workspace dependencies (including build tools for native argon2 if needed)
FROM base AS deps
RUN apt-get update && apt-get install -y --no-install-recommends \
    ca-certificates openssl python3 make g++ \
    && rm -rf /var/lib/apt/lists/*
COPY package.json package-lock.json tsconfig.base.json tsconfig.json ./
COPY packages/shared/package.json ./packages/shared/
COPY apps/api/package.json ./apps/api/
COPY apps/web/package.json ./apps/web/
RUN npm ci

# 2. Build shared types, Prisma Client, and Express API TypeScript output
FROM deps AS builder
COPY prisma ./prisma
COPY packages/shared ./packages/shared
COPY apps/api ./apps/api
RUN npx prisma generate
RUN npm run build --workspace=@securelens/shared
RUN npm run build --workspace=@securelens/api

# 3. Production-only node_modules (zero devDependencies in runtime)
FROM base AS prod-deps
RUN apt-get update && apt-get install -y --no-install-recommends \
    ca-certificates openssl python3 make g++ \
    && rm -rf /var/lib/apt/lists/*
COPY package.json package-lock.json ./
COPY packages/shared/package.json ./packages/shared/
COPY apps/api/package.json ./apps/api/
COPY apps/web/package.json ./apps/web/
RUN npm ci --omit=dev --workspace=@securelens/api --workspace=@securelens/shared --include-workspace-root=false

# 4. Lean one-shot Prisma migrator target (zero compilers, zero app/dev dependencies)
FROM node:22-bookworm-slim AS migrator
WORKDIR /app
ENV NODE_ENV=production

RUN apt-get update && apt-get install -y --no-install-recommends \
    ca-certificates openssl \
    && rm -rf /var/lib/apt/lists/* \
    && npm install --no-save --no-audit --no-fund prisma@6.19.3 \
    && npm cache clean --force \
    && chown -R node:node /app

COPY --chown=node:node prisma/schema.prisma ./prisma/schema.prisma
COPY --chown=node:node prisma/migrations ./prisma/migrations

USER node
CMD ["./node_modules/.bin/prisma", "migrate", "deploy"]

# 5. Minimal non-root Express API runtime
FROM node:22-bookworm-slim AS runtime
WORKDIR /app
ENV NODE_ENV=production \
    PORT=4000 \
    UPLOAD_DIR=/data/uploads \
    STORAGE_DIR=/data/storage

RUN apt-get update && apt-get install -y --no-install-recommends \
    ca-certificates openssl \
    && rm -rf /var/lib/apt/lists/* \
    && groupadd --gid 1001 securelens \
    && useradd --uid 1001 --gid securelens --create-home --shell /usr/sbin/nologin securelens \
    && mkdir -p /data/uploads /data/storage \
    && chown -R securelens:securelens /data \
    && chmod 0700 /data/uploads /data/storage

COPY --from=prod-deps --chown=securelens:securelens /app/node_modules ./node_modules
COPY --from=builder --chown=securelens:securelens /app/node_modules/.prisma ./node_modules/.prisma
COPY --from=builder --chown=securelens:securelens /app/node_modules/@prisma/client ./node_modules/@prisma/client
COPY --from=builder --chown=securelens:securelens /app/packages/shared/package.json ./packages/shared/package.json
COPY --from=builder --chown=securelens:securelens /app/packages/shared/dist ./packages/shared/dist
COPY --from=builder --chown=securelens:securelens /app/apps/api/package.json ./apps/api/package.json
COPY --from=builder --chown=securelens:securelens /app/apps/api/dist ./apps/api/dist
COPY --from=builder --chown=securelens:securelens /app/apps/api/rules ./apps/api/rules
COPY --from=builder --chown=securelens:securelens /app/prisma/schema.prisma ./prisma/schema.prisma

USER securelens
EXPOSE 4000

HEALTHCHECK --interval=15s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 4000) + '/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["node", "apps/api/dist/server.js"]

