# SecureLens — Production Deployment Guide (Oracle Cloud Always Free ARM64)

This guide walks step-by-step through deploying **SecureLens** on an **Oracle Cloud Infrastructure (OCI) Always Free Ubuntu ARM64 (Ampere A1)** VM using Docker, Docker Compose, and Caddy for automatic HTTPS.

> **Budget & Scope:** Everything in this guide uses **free-tier infrastructure only**. No cloud server has been provisioned yet, and no paid resources are required (you only need a domain name pointing to your VM IP for automatic Let's Encrypt HTTPS, or a free DNS hostname).

---

## 1. Architecture & Verified ARM64 Compatibility

All 8 services run on a single private Docker bridge network (`securelens_internal`). **PostgreSQL and Redis are never exposed to the public internet.** Only **Caddy** publishes ports `80` and `443`.

| Service       | Image / Base                                      |   Measured ARM64 Size | User                  | Exposed Port        | Health Check                                  |
| :------------ | :------------------------------------------------ | --------------------: | :-------------------- | :------------------ | :-------------------------------------------- |
| `caddy`       | `caddy:2-alpine`                                  |                ~50 MB | Caddy                 | `80`, `443/tcp+udp` | Reverse proxy + TLS                           |
| `web`         | `docker/web.Dockerfile` (`node:22-bookworm-slim`) |              `461 MB` | `nextjs` (`1001`)     | Internal `3000`     | `GET /`                                       |
| `api`         | `docker/api.Dockerfile` (`runtime` target)        |              `878 MB` | `securelens` (`1001`) | Internal `4000`     | `GET /health`                                 |
| `ai-worker`   | `docker/ai-worker.Dockerfile`                     |              `878 MB` | `securelens` (`1001`) | None                | Heartbeat file (`/tmp/ai-worker.heartbeat`)   |
| `scan-worker` | `docker/scan-worker.Dockerfile`                   |             `1.46 GB` | `securelens` (`1001`) | None                | Heartbeat file (`/tmp/scan-worker.heartbeat`) |
| `migrate`     | `docker/api.Dockerfile` (`migrator` target)       | `590 MB` _(one-shot)_ | `node`                | None                | Exits `0` after `prisma migrate deploy`       |
| `postgres`    | `postgres:16-alpine`                              |              `426 MB` | `postgres`            | Internal `5432`     | `pg_isready`                                  |
| `redis`       | `redis:7-alpine`                                  |             `59.3 MB` | `redis`               | Internal `6379`     | `redis-cli ping` (with `REDISCLI_AUTH`)       |

**Verified `linux/arm64` compatibility (tested locally on `aarch64` Docker Engine 29.5.2):**

- `semgrep 1.190.0` installs via Python `venv` + `pip` and executes natively on `aarch64` as non-root `uid=1001(securelens)`.
- `argon2` native module, Prisma `6.19.3` query engine (Debian Bookworm OpenSSL 3), and Next.js `15.5.31` standalone server all build and run natively on `linux/arm64`.
- **`linux/amd64` note:** The same Dockerfiles use `node:22-bookworm-slim` and standard apt/pip packages and do not hardcode ARM64 binaries, so they are compatible with both `linux/arm64` and `linux/amd64`. _(Only `linux/arm64` was live-built and tested in this environment.)_

**Memory limits configured (fits comfortably within Always Free 4 OCPU / 24 GB RAM Ampere A1, or 2 OCPU / 12 GB RAM):**

- `postgres`: `1 GB` · `redis`: `384 MB` · `api`: `512 MB` · `web`: `512 MB` · `ai-worker`: `512 MB` · `scan-worker`: `1.5 GB` · `caddy`: `256 MB` (~`4.7 GB` total capped memory).

---

## 2. Provision the Oracle Cloud Always Free VM

1. Create an **OCI Always Free** Compute instance:
   - **Image:** Ubuntu `22.04` or `24.04` Minimal (`aarch64` / ARM).
   - **Shape:** `VM.Standard.A1.Flex` — **Always Free** allows up to 4 OCPUs & 24 GB RAM total (e.g., `2 OCPUs / 12 GB RAM` or `4 OCPUs / 24 GB RAM`).
   - **Boot Volume:** `50–100 GB` (Stay within 200 GB Always Free block volume allowance).
   - **SSH Key:** Download and safeguard your SSH private key.
2. **OCI VCN Security List (Ingress Rules):**
   - Allow `TCP 22` from your own IP (SSH).
   - Allow `TCP 80` from `0.0.0.0/0` (HTTP redirect + ACME challenge).
   - Allow `TCP 443` and `UDP 443` from `0.0.0.0/0` (HTTPS + HTTP/3).
   - **DO NOT open `5432`, `6379`, `3000`, or `4000`.**
3. **Point DNS:** Create an `A` record pointing your domain (e.g., `securelens.yourdomain.com`) to the VM's public IPv4 address.

---

## 3. Prepare the Ubuntu Server

SSH into the VM:

```bash
ssh ubuntu@<YOUR_VM_PUBLIC_IP>
```

Update OS packages, configure firewall (`ufw` / Ubuntu iptables on OCI), and add optional swap:

```bash
sudo apt-get update && sudo apt-get upgrade -y
sudo apt-get install -y ca-certificates curl gnupg git

# Open HTTP/HTTPS on the Ubuntu host firewall (OCI Ubuntu images restrict 80/443 by default)
sudo iptables -I INPUT 6 -m state --state NEW -p tcp --dport 80 -j ACCEPT
sudo iptables -I INPUT 6 -m state --state NEW -p tcp --dport 443 -j ACCEPT
sudo iptables -I INPUT 6 -m state --state NEW -p udp --dport 443 -j ACCEPT
sudo apt-get install -y iptables-persistent && sudo netfilter-persistent save

# Optional 2 GB swap safety buffer
sudo fallocate -l 2G /swapfile && sudo chmod 600 /swapfile && sudo mkswap /swapfile && sudo swapon /swapfile
echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab
```

Install Docker Engine + Docker Compose plugin:

```bash
curl -fsSL https://get.docker.com | sudo sh
sudo usermod -aG docker "$USER"
# Log out and back in so the docker group takes effect
exit
```

Reconnect and confirm:

```bash
docker version
docker compose version   # Note: use `docker compose` (plugin) or `docker-compose` (standalone)
```

---

## 4. Clone & Configure Production Environment

```bash
git clone https://github.com/dheeraj17082005/SecureLens.git
cd SecureLens
cp .env.production.example .env.production
chmod 600 .env.production
```

Generate strong secrets (run on the server; do not paste into chat or commit to Git):

```bash
openssl rand -hex 48   # -> SESSION_SECRET
openssl rand -hex 24   # -> POSTGRES_PASSWORD
openssl rand -hex 24   # -> REDIS_PASSWORD
```

Edit `.env.production` (`nano .env.production`) and set:

- `SITE_ADDRESS=securelens.yourdomain.com`
- `FRONTEND_URL=https://securelens.yourdomain.com`
- `NEXT_PUBLIC_API_URL=/api`
- `COOKIE_SECURE=true`
- `TRUST_PROXY=1`
- `SESSION_SECRET`, `POSTGRES_PASSWORD`, `REDIS_PASSWORD` (unique generated values)
- `GEMINI_API_KEY` and `GEMINI_MODEL=gemini-3.5-flash-lite`

> **Never commit `.env.production`** (it is ignored by both `.gitignore` and `.dockerignore`).

---

## 5. Start the Production Stack

```bash
docker compose -f docker-compose.prod.yml --env-file .env.production up -d --build
```

Verify every container (wait ~30–60s for `api`, `web`, and workers to become healthy):

```bash
docker compose -f docker-compose.prod.yml --env-file .env.production ps
docker compose -f docker-compose.prod.yml --env-file .env.production logs migrate
```

Expected status:

- `migrate`: `Exited (0)` (all 4 migrations applied)
- `postgres`, `redis`, `api`, `scan-worker`, `ai-worker`, `web`: `Up ... (healthy)`
- `caddy`: `Up`

Verify HTTPS and API health:

```bash
curl -sI https://securelens.yourdomain.com/ | head -n 10
curl -s https://securelens.yourdomain.com/health
```

---

## 6. Database Migrations, Backups & Restore

### Applying Future Migrations (Zero Race Conditions)

The `migrate` service runs `prisma migrate deploy` automatically once before `api`, `scan-worker`, and `ai-worker` start. To re-run migrations manually after pulling code:

```bash
docker compose -f docker-compose.prod.yml --env-file .env.production run --rm migrate
```

### Safe PostgreSQL Backup

```bash
mkdir -p ~/securelens-backups
docker compose -f docker-compose.prod.yml --env-file .env.production exec -T postgres \
  sh -c 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" --clean --if-exists' \
  | gzip > ~/securelens-backups/db-$(date +%F-%H%M).sql.gz
```

### Uploaded Archives Backup

```bash
docker run --rm \
  -v securelens_uploads_data:/data:ro \
  -v ~/securelens-backups:/backup \
  alpine tar czf /backup/uploads-$(date +%F-%H%M).tar.gz -C /data .
```

### Restore PostgreSQL Backup

```bash
gunzip -c ~/securelens-backups/db-YYYY-MM-DD-HHMM.sql.gz | \
  docker compose -f docker-compose.prod.yml --env-file .env.production exec -T postgres \
  sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB"'
```

### Restore Uploaded Archives

```bash
docker run --rm \
  -v securelens_uploads_data:/data \
  -v ~/securelens-backups:/backup:ro \
  alpine sh -c 'tar xzf /backup/uploads-YYYY-MM-DD-HHMM.tar.gz -C /data && chown -R 1001:1001 /data'
```

---

## 7. Logs, Updating & Troubleshooting

```bash
# Follow logs across all services (or append service name, e.g. scan-worker)
docker compose -f docker-compose.prod.yml --env-file .env.production logs -f --tail=100

# Check container resource usage
docker stats

# Update to latest Git commit (preserves all named volumes & DB data)
git pull origin main
docker compose -f docker-compose.prod.yml --env-file .env.production up -d --build

# Restart a single service gracefully
docker compose -f docker-compose.prod.yml --env-file .env.production restart scan-worker
```

### Common Issues

- **Caddy certificate fails:** Ensure DNS `A` record points to the VM public IP, and **both** OCI VCN Ingress Rules **and** host `iptables` allow `TCP 80` and `TCP 443`.
- **Login succeeds but `/api/auth/me` returns `401`:** Verify `SITE_ADDRESS`, `FRONTEND_URL` (exact `https://` scheme, no trailing slash), and `COOKIE_SECURE=true` (only set `COOKIE_SECURE=false` for local plain-HTTP Docker testing).
- **Scans fail immediately in `scan-worker`:** Check `docker compose ... logs scan-worker`. If the VM blocks outbound access to `semgrep.dev`, set `SEMGREP_CONFIGS=/app/apps/api/rules/securelens-security.yml,/app/apps/api/rules/js-security-fallback.yml` in `.env.production` for offline local rules.
- **Permission denied writing to `/data/uploads`:** Existing volumes must be owned by `1001:1001` (`securelens`):
  `docker compose -f docker-compose.prod.yml --env-file .env.production exec -u root api chown -R 1001:1001 /data`

### Local Plain-HTTP Production Compose Testing

To test `docker-compose.prod.yml` locally without a domain or TLS:

```bash
cp .env.production.example .env.production.local
# Set: SITE_ADDRESS=:80, HTTP_PORT=8080, FRONTEND_URL=http://localhost:8080, COOKIE_SECURE=false
docker compose -f docker-compose.prod.yml --env-file .env.production.local up -d --build
```

_(Remember to remove `.env.production.local` when done; never commit it.)_
