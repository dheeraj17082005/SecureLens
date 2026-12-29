# SecureLens

**AI-Powered Code Security Scanning Platform for Node.js Projects**

![Next.js](https://img.shields.io/badge/Next.js-15-000000?logo=next.js&logoColor=white)
![Express](https://img.shields.io/badge/Express-4.21-1f2937?logo=express&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-5.8-3178c6?logo=typescript&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-16-336791?logo=postgresql&logoColor=white)
![Prisma](https://img.shields.io/badge/Prisma-6.19-2d3748?logo=prisma&logoColor=white)
![Redis](https://img.shields.io/badge/Redis-7-dc382d?logo=redis&logoColor=white)
![Semgrep](https://img.shields.io/badge/Semgrep-1.190-18a34a)
![Docker](https://img.shields.io/badge/Docker-Compose-2496ed?logo=docker&logoColor=white)

**SecureLens** lets developers upload zipped Node.js projects, run asynchronous **Semgrep** static analysis in isolated background workers, triage vulnerability findings stored in **PostgreSQL**, and generate secret-redacted **Google Gemini** explanations and before/after code fix suggestions — isolated per authenticated user workspace.

> **Safety Notice:** AI-generated fixes are **recommendations for human review only**. SecureLens never automatically modifies uploaded source archives and never executes uploaded project code or runs `npm install` on uploaded projects.

---

## Quick Start — Run with Docker

This is the recommended way for reviewers and interviewers to run the complete SecureLens stack locally. No local Node.js, PostgreSQL, Redis, or Semgrep installation is required.

> **First startup note:** The first run builds 5 multi-stage Docker images (including the Python venv and Semgrep CLI inside `scan-worker`) and may take several minutes depending on your network and CPU. Subsequent starts take seconds.

### 1. Prerequisites

- [Docker Desktop](https://www.docker.com/products/docker-desktop/) (macOS/Windows) or Docker Engine with the Compose plugin (Linux).
- `openssl` (pre-installed on macOS and most Linux distributions) for generating random secrets.

### 2. Clone the Repository

```bash
git clone https://github.com/dheeraj17082005/SecureLens.git
cd SecureLens
```

### 3. Create `.env.production`

Copy the production template and lock down its file permissions:

```bash
cp .env.production.example .env.production
chmod 600 .env.production
```

Generate strong unique secrets:

```bash
openssl rand -hex 48   # use for SESSION_SECRET
openssl rand -hex 24   # use for POSTGRES_PASSWORD
openssl rand -hex 24   # use for REDIS_PASSWORD
```

Edit `.env.production` with the following values for **local HTTP use**:

```env
SITE_ADDRESS=:80
HTTP_PORT=80
HTTPS_PORT=443
FRONTEND_URL=http://localhost
NEXT_PUBLIC_API_URL=/api

TRUST_PROXY=1
# Set COOKIE_SECURE=false ONLY for local plain-HTTP Docker testing.
# Keep COOKIE_SECURE=true in HTTPS deployments.
COOKIE_SECURE=false

SESSION_SECRET=<paste-96-char-hex-secret>
SESSION_TTL_MS=604800000

POSTGRES_USER=securelens
POSTGRES_PASSWORD=<paste-48-char-hex-password>
POSTGRES_DB=securelens

REDIS_PASSWORD=<paste-48-char-hex-password>

# Optional to start the app, required for live AI explanations & suggested fixes:
GEMINI_API_KEY=
GEMINI_MODEL=gemini-3.5-flash-lite
```

> **Note:** Leaving `GEMINI_API_KEY` empty allows the entire app, authentication, ZIP upload, Semgrep scanning, and findings triage to work normally. AI endpoints will simply report that Gemini is unconfigured (`503`) until a key is set.

### 4. Start the Stack

```bash
docker compose -f docker-compose.prod.yml --env-file .env.production up -d --build
```

_(If your environment uses the standalone binary, replace `docker compose` with `docker-compose`.)_

The Compose stack automatically starts PostgreSQL 16 and Redis 7 (internal-only, password-protected), runs the one-shot `migrate` service (`prisma migrate deploy`), and starts `api`, `scan-worker`, `ai-worker`, `web`, and `caddy`.

### 5. Open SecureLens

Open **`http://localhost`** in your browser:

- Public landing page: `http://localhost`
- Create an account: `http://localhost/signup`
- Sign in: `http://localhost/login`
- Health check: `http://localhost/health`

_(Tip: you can test scanning immediately by zipping `securelens-test-project/` — which contains only clearly labeled fake placeholders for static testing — and uploading it from **New scan**.)_

### Everyday Docker Operations

```bash
# Check container health and status
docker compose -f docker-compose.prod.yml --env-file .env.production ps

# Follow logs (optionally append a service name such as api, scan-worker, ai-worker, or web)
docker compose -f docker-compose.prod.yml --env-file .env.production logs -f --tail=100

# Stop containers without removing them
docker compose -f docker-compose.prod.yml --env-file .env.production stop

# Restart the stack (or a single service)
docker compose -f docker-compose.prod.yml --env-file .env.production restart

# Stop and remove containers & network while KEEPING persistent database and upload volumes
docker compose -f docker-compose.prod.yml --env-file .env.production down
```

> **Data safety warning:** Do **not** append `-v` to `docker compose down` for normal stops — `down -v` permanently deletes the named PostgreSQL, Redis, and uploaded archive volumes.

For deploying to an **Oracle Cloud Always Free Ubuntu ARM64 Ampere A1 VM** with automatic Let's Encrypt HTTPS, firewall rules, and backup/restore commands, see [DEPLOYMENT.md](DEPLOYMENT.md).

---

## Key Features

### Implemented & Verified

- **Multi-user authentication & authorization:** Signup, login, logout, persistent sessions (`GET /api/auth/me`), **Argon2id** password hashing, HttpOnly server-managed PostgreSQL sessions, session ID rotation on login, `Origin`/`Referer` + `X-CSRF-Token` CSRF protection, and auth rate limiting (`express-rate-limit`).
- **Strict per-user data isolation:** Every project, scan, finding, AI insight, and dashboard metric is scoped to the authenticated user at the PostgreSQL/Prisma query level (returning `404` for unowned or nonexistent UUIDs).
- **Hardened ZIP upload & extraction:** Pre-upload UUID and project-ownership checks before Multer writes to disk, UUID server-side filenames, magic-byte validation, and streaming `yauzl` extraction blocking ZIP-slip/path traversal, null bytes, symlinks, encrypted entries, excessive entry counts, and decompression bombs.
- **Asynchronous Semgrep scanning:** Redis 7 + BullMQ (`securelens-scans`) queue and dedicated worker running **Semgrep CLI `1.190.0`** (`spawn`, `shell: false`) with sanitized env, private per-scan `0o700` temp dir, `--timeout` & `--max-target-bytes`, `p/default` plus custom rules (`apps/api/rules/securelens-security.yml`), and safe non-retryable failure handling.
- **Secret redaction before DB & AI:** Pattern, assignment, dotenv, and Semgrep secret-metadata redaction runs both before storing findings in PostgreSQL (`codeSnippet`, `description`) and before building Gemini prompts.
- **AI vulnerability explanations & suggested fixes:** Official `@google/genai` SDK via BullMQ (`ai-explanation`, `ai-fix`) and dedicated worker, strict Zod JSON validation, atomic transactional slot claiming (`INSERT ... ON CONFLICT DO NOTHING` + `SELECT ... FOR UPDATE`), independent explanation/fix caching, automatic frontend polling (`1s` initial, `1.5s` interval, `90s` ceiling), and URL-persisted active AI tab (`aiTab`).
- **Production Docker stack & Caddy reverse proxy:** Multi-stage non-root images (`node:22-bookworm-slim`), lean `590 MB` one-shot `migrate` image, internal-only DB/Redis, heartbeat-based worker health checks, persistent named volumes (`pgdata`, `redisdata`, `uploads_data`, `storage_data`), Helmet + Next.js CSP headers, and Caddy reverse proxy (`docker/Caddyfile`).

### Current Status & Known Limitations

- **Verified locally on `linux/arm64` (`aarch64`):** All 8 Docker Compose services built, passed health checks, ran real Semgrep `1.190.0` scanning (`16` findings on `securelens-test-project.zip`), completed live Gemini explanation + fix generation, enforced user isolation, and persisted data/uploads across `--force-recreate`.
- **Not yet verified on `linux/amd64` Docker:** Dockerfiles contain no hardcoded ARM64 binaries, but only `linux/arm64` was live-built and tested.
- **Not yet deployed to cloud:** [DEPLOYMENT.md](DEPLOYMENT.md) documents the Oracle Cloud Always Free setup; no cloud server has been provisioned yet.
- **In-memory rate limiting:** Auth rate limits use `express-rate-limit`'s default in-memory store (resets on API restart; switch to Redis store before horizontal scaling). Upload/AI endpoints are authenticated but not yet individually rate-limited.
- **Dependency advisories:** Production audit (`npm audit --omit=dev --workspace=@securelens/api --workspace=@securelens/shared`) reports 5 high advisories requiring major-version upgrades (`zod` v4 — partially reachable but bounded by `1mb` JSON limit & schema `.max()`; `prisma` 8 / `@prisma/config` — CLI-only, not reachable at runtime).
- **Planned:** Cloud deployment, automated Playwright E2E tests, screenshots/demo recording, TTL cleanup for `uploads/`, Redis-backed rate limiting, container-level Semgrep egress sandboxing, password reset/email verification, and OpenRouter provider implementation.

---

## Architecture Overview

```mermaid
flowchart LR
  User[Browser] --> Caddy[Caddy Reverse Proxy]
  Caddy --> Web[Next.js Web App]
  Caddy --> API[Express REST API]

  API --> DB[(PostgreSQL 16)]
  API --> Uploads[(uploads_data Volume)]
  API --> Redis[(Redis 7 BullMQ)]

  Redis --> ScanWorker[Scan Worker]
  Uploads --> ScanWorker
  ScanWorker --> Storage[(storage_data Temp)]
  ScanWorker --> Semgrep[Semgrep CLI]
  Semgrep --> ScanWorker
  ScanWorker --> DB

  Redis --> AIWorker[AI Worker]
  Uploads --> AIWorker
  AIWorker --> Gemini[Google Gemini API]
  Gemini --> AIWorker
  AIWorker --> DB
```

| Service       | Purpose                                                    | Network Exposure      |
| :------------ | :--------------------------------------------------------- | :-------------------- |
| `caddy`       | Reverse proxy, request size limit (`60MB`), TLS/redirects  | Public `80`, `443`    |
| `web`         | Next.js 15 standalone frontend (`apps/web`)                | Internal `3000`       |
| `api`         | Express REST API (`apps/api`), auth, uploads, triage       | Internal `4000`       |
| `scan-worker` | BullMQ worker executing streaming `yauzl` + Semgrep CLI    | Internal only         |
| `ai-worker`   | BullMQ worker extracting redacted context + calling Gemini | Internal only         |
| `migrate`     | One-shot Prisma migration runner (`prisma migrate deploy`) | Internal only (exits) |
| `postgres`    | PostgreSQL 16 persistence (`pgdata` volume)                | Internal `5432`       |
| `redis`       | Authenticated Redis 7 queue broker (`redisdata` volume)    | Internal `6379`       |

---

## Database Schema

```mermaid
erDiagram
  User ||--o{ Session : has
  User ||--o{ Project : owns
  Project ||--o{ Scan : contains
  Scan ||--o{ Finding : detects
  Finding ||--o| AIInsight : explains

  User {
    uuid id PK
    string name
    string email UK
    text password_hash
  }
  Session {
    uuid id PK
    uuid user_id FK
    string token_hash UK
    timestamp expires_at
  }
  Project {
    uuid id PK
    uuid user_id FK "nullable for legacy rows"
    string name
    text description
  }
  Scan {
    uuid id PK
    uuid project_id FK
    enum status "PENDING RUNNING COMPLETED FAILED"
    int total_findings
  }
  Finding {
    uuid id PK
    uuid scan_id FK
    string rule_id
    enum severity "ERROR WARNING INFO"
    enum status "OPEN RESOLVED IGNORED"
  }
  AIInsight {
    uuid id PK
    uuid finding_id FK UK
    enum explanation_status
    enum fix_status
    text explanation
    text fixed_code
  }
```

---

## API Overview

| Method         | Endpoint                       | Auth           | Purpose                                               |
| :------------- | :----------------------------- | :------------- | :---------------------------------------------------- |
| `GET`          | `/health`, `/api/health`       | Public         | Service health check                                  |
| `POST`         | `/api/auth/register`           | Public         | Register account (Argon2id, rate-limited)             |
| `POST`         | `/api/auth/login`              | Public         | Login, rotate session ID, set HttpOnly cookie         |
| `GET`          | `/api/auth/me`                 | Session        | Current user and session-bound `csrfToken`            |
| `POST`         | `/api/auth/logout`             | Session + CSRF | Delete server session and clear cookie                |
| `POST` / `GET` | `/api/projects`                | Session + CSRF | Create or list authenticated user's projects          |
| `GET`          | `/api/projects/:id`            | Session        | Project details and scan history (`404` if unowned)   |
| `POST`         | `/api/projects/:id/scans`      | Session + CSRF | Upload `.zip` archive (`file` field), returns `202`   |
| `GET`          | `/api/scans/:id`               | Session        | Scan status and metadata                              |
| `GET`          | `/api/scans/:id/findings`      | Session        | Paginated findings (`severity`, `status`, `filePath`) |
| `PATCH`        | `/api/findings/:id`            | Session + CSRF | Update finding status (`OPEN`, `RESOLVED`, `IGNORED`) |
| `POST`         | `/api/findings/:id/ai/explain` | Session + CSRF | Return cached explanation (`200`) or enqueue (`202`)  |
| `POST`         | `/api/findings/:id/ai/fix`     | Session + CSRF | Return cached fix (`200`) or enqueue (`202`)          |
| `GET`          | `/api/findings/:id/ai`         | Session        | Retrieve persisted AI insights and statuses           |
| `GET`          | `/api/dashboard/stats`         | Session        | Aggregated stats scoped to authenticated user         |

---

## Documentation & Key Files

- [DEPLOYMENT.md](DEPLOYMENT.md) — Oracle Cloud Always Free Ubuntu ARM64 deployment, firewall, HTTPS, backups, and restore guide
- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) — System design and architectural trade-offs
- [docs/AI_DESIGN.md](docs/AI_DESIGN.md) — Prompt engineering, secret redaction, Zod schemas, and caching
- [docs/TECHNICAL_WALKTHROUGH.md](docs/TECHNICAL_WALKTHROUGH.md) — Engineering walkthrough and evaluator Q&A
- [docs/DEMO_SCRIPT.md](docs/DEMO_SCRIPT.md) — Product demo storyboard
- [docker-compose.prod.yml](docker-compose.prod.yml) — Production Docker Compose definition
- [docker/Caddyfile](docker/Caddyfile) — Caddy reverse proxy configuration
- [.env.production.example](.env.production.example) — Documented production environment template

---

## Development Setup (For Contributors)

> **Optional:** Reviewers who only want to run SecureLens should use the [Quick Start — Run with Docker](#quick-start--run-with-docker) section above instead.

### Prerequisites

- Node.js `>=20` and npm `>=10`
- Docker (for `docker-compose.yml` PostgreSQL 16 + Redis 7)
- Semgrep CLI (`brew install semgrep` or `pipx install semgrep`)
- Optional `GEMINI_API_KEY` for live AI generation

### Local Workflow

```bash
npm install
cp .env.example .env
# Edit .env with local credentials and generate SESSION_SECRET:
node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"

npm run infra:up            # Start local PostgreSQL 16 & Redis 7 on 127.0.0.1
npm run db:generate         # Generate Prisma Client
npm run db:migrate:deploy   # Apply SQL migrations non-destructively
npm run build:shared        # Build shared TypeScript contracts
```

Start the 4 development processes in separate terminals:

```bash
npm run dev:api             # Express API      -> http://localhost:4000
npm run dev:worker          # Semgrep Worker   -> securelens-scans queue
npm run dev:ai-worker       # AI Worker        -> ai-explanation, ai-fix queues
npm run dev:web             # Next.js Frontend -> http://localhost:3000
```

### Verification & Test Commands

```bash
npm run db:validate         # Validate Prisma schema
npm run typecheck           # TypeScript checks across all workspaces
npm run lint                # ESLint across monorepo
npm run format:check        # Prettier verification
npm run test:api            # Unit tests (archive, Semgrep, AI redaction/prompts, API, queue)
npm run test:integration    # PostgreSQL 16 + Argon2id + Semgrep + CSRF + User A/B isolation
npm run build               # Production builds for shared, api, and web
```

---

## Project Structure

```text
securelens/
├── apps/
│   ├── api/                    # Express REST API, Semgrep & AI workers, custom rules, tests
│   └── web/                    # Next.js 15 frontend (App Router, standalone output)
├── docker/                     # Dockerfiles (api/migrator, scan-worker, ai-worker, web) & Caddyfile
├── docs/                       # Architecture, AI design, walkthrough, demo script
├── packages/shared/            # Shared TypeScript DTOs and enums
├── prisma/                     # Prisma schema and 4 non-destructive SQL migrations
├── securelens-test-project/    # Intentionally vulnerable sample fixture (fake placeholders only)
├── docker-compose.yml          # Local dev PostgreSQL 16 & Redis 7
├── docker-compose.prod.yml     # Production 8-service stack with Caddy
├── DEPLOYMENT.md               # Oracle Cloud ARM64 deployment guide
├── .env.example                # Local development env template
└── .env.production.example     # Production Docker env template
```

---

## Author

Built by **Dheeraj Kumar** ([github.com/dheeraj17082005](https://github.com/dheeraj17082005)) — SecureLens AI-Powered Code Security Scanning Platform.
