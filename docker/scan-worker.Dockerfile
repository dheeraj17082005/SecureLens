# syntax=docker/dockerfile:1.7
# Multi-stage production Dockerfile for SecureLens Semgrep Scan Worker.
# Installs official Semgrep CLI in an isolated Python venv and runs as non-root.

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
RUN npm ci --omit=dev --workspace=@securelens/api --workspace=@securelens/shared --include-workspace-root=false

FROM node:22-bookworm-slim AS runtime
WORKDIR /app
ENV NODE_ENV=production \
    UPLOAD_DIR=/data/uploads \
    STORAGE_DIR=/data/storage \
    SEMGREP_BIN=/opt/semgrep-venv/bin/semgrep \
    SEMGREP_CONFIGS=p/default,/app/apps/api/rules/securelens-security.yml \
    WORKER_HEARTBEAT_PATH=/tmp/scan-worker.heartbeat \
    PATH="/opt/semgrep-venv/bin:${PATH}"

# Install Python 3 venv + Semgrep CLI (verifying CLI executes cleanly on target arch)
RUN apt-get update && apt-get install -y --no-install-recommends \
    ca-certificates openssl python3 python3-venv \
    && rm -rf /var/lib/apt/lists/* \
    && python3 -m venv /opt/semgrep-venv \
    && /opt/semgrep-venv/bin/pip install --no-cache-dir --upgrade pip \
    && /opt/semgrep-venv/bin/pip install --no-cache-dir semgrep \
    && /opt/semgrep-venv/bin/semgrep --version \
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

HEALTHCHECK --interval=20s --timeout=5s --start-period=25s --retries=3 \
  CMD node -e "const fs=require('fs'); const p=process.env.WORKER_HEARTBEAT_PATH; if(!p||!fs.existsSync(p)) process.exit(1); const age=Date.now()-Number(fs.readFileSync(p,'utf8').trim()); process.exit(Number.isFinite(age)&&age<60000?0:1);"

CMD ["node", "apps/api/dist/workers/scan.worker.js"]

