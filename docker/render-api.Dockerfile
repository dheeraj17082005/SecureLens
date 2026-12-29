# syntax=docker/dockerfile:1.7
# Render Free Tier combined Dockerfile for SecureLens API + inline scan/AI execution.
# Runs `prisma migrate deploy` idempotently on startup, then starts Express API.
# Note: Production multi-container Docker Compose continues using docker/api.Dockerfile,
# docker/scan-worker.Dockerfile, and docker/ai-worker.Dockerfile unchanged.

FROM node:22-bookworm-slim AS base
WORKDIR /app

FROM base AS deps
RUN apt-get update && apt-get install -y --no-install-recommends \
    ca-certificates openssl python3 make g++ \
    && rm -rf /var/lib/apt/lists/*
COPY package.json package-lock.json tsconfig.base.json tsconfig.json ./
COPY packages/shared/package.json ./packages/shared/
COPY apps/api/package.json ./apps/api/
COPY apps/web/package.json ./apps/web/
RUN npm ci

FROM deps AS builder
COPY prisma ./prisma
COPY packages/shared ./packages/shared
COPY apps/api ./apps/api
RUN npx prisma generate
RUN npm run build --workspace=@securelens/shared
RUN npm run build --workspace=@securelens/api

FROM base AS prod-deps
RUN apt-get update && apt-get install -y --no-install-recommends \
    ca-certificates openssl python3 make g++ \
    && rm -rf /var/lib/apt/lists/*
COPY package.json package-lock.json ./
COPY packages/shared/package.json ./packages/shared/
COPY apps/api/package.json ./apps/api/
COPY apps/web/package.json ./apps/web/
RUN npm ci --omit=dev --workspace=@securelens/api --workspace=@securelens/shared --include-workspace-root=false \
    && npm install --no-save --no-audit --no-fund prisma@6.19.3 \
    && npm cache clean --force

FROM node:22-bookworm-slim AS runtime
WORKDIR /app
ENV NODE_ENV=production \
    PORT=4000 \
    JOB_EXECUTION_MODE=inline \
    UPLOAD_DIR=/tmp/securelens-uploads \
    STORAGE_DIR=/tmp/securelens-storage \
    SEMGREP_BIN=/opt/semgrep-venv/bin/semgrep \
    SEMGREP_CONFIGS=p/default,/app/apps/api/rules/securelens-security.yml \
    SEMGREP_MAX_CONCURRENCY=1 \
    MAX_UPLOAD_SIZE_BYTES=10485760 \
    MAX_EXTRACTED_SIZE_BYTES=31457280 \
    SEMGREP_TIMEOUT_MS=60000 \
    PATH="/opt/semgrep-venv/bin:${PATH}"

RUN apt-get update && apt-get install -y --no-install-recommends \
    ca-certificates openssl python3 python3-venv \
    && rm -rf /var/lib/apt/lists/* \
    && python3 -m venv /opt/semgrep-venv \
    && /opt/semgrep-venv/bin/pip install --no-cache-dir --upgrade pip \
    && /opt/semgrep-venv/bin/pip install --no-cache-dir semgrep \
    && /opt/semgrep-venv/bin/semgrep --version \
    && groupadd --gid 1001 securelens \
    && useradd --uid 1001 --gid securelens --create-home --shell /usr/sbin/nologin securelens \
    && mkdir -p /tmp/securelens-uploads /tmp/securelens-storage \
    && chown -R securelens:securelens /tmp/securelens-uploads /tmp/securelens-storage \
    && chmod 0700 /tmp/securelens-uploads /tmp/securelens-storage

COPY --from=prod-deps --chown=securelens:securelens /app/node_modules ./node_modules
COPY --from=builder --chown=securelens:securelens /app/node_modules/.prisma ./node_modules/.prisma
COPY --from=builder --chown=securelens:securelens /app/node_modules/@prisma/client ./node_modules/@prisma/client
COPY --from=builder --chown=securelens:securelens /app/packages/shared/package.json ./packages/shared/package.json
COPY --from=builder --chown=securelens:securelens /app/packages/shared/dist ./packages/shared/dist
COPY --from=builder --chown=securelens:securelens /app/apps/api/package.json ./apps/api/package.json
COPY --from=builder --chown=securelens:securelens /app/apps/api/dist ./apps/api/dist
COPY --from=builder --chown=securelens:securelens /app/apps/api/rules ./apps/api/rules
COPY --from=builder --chown=securelens:securelens /app/prisma ./prisma

USER securelens
EXPOSE 4000

HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 4000) + '/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["sh", "-c", "./node_modules/.bin/prisma migrate deploy && exec node apps/api/dist/server.js"]

