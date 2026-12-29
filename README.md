# SecureLens — AI-Powered Code Security Scanning Platform

**SecureLens** is a multi-user full-stack code security scanning platform that lets developers upload zipped Node.js projects, run asynchronous **Semgrep** static analysis, triage normalized vulnerability findings in **PostgreSQL**, and generate secret-redacted **Google Gemini** explanations and suggested code fixes — isolated per authenticated user workspace.

> **Safety Notice:** AI-generated fixes are **recommendations for human review only**. SecureLens never modifies uploaded source archives and never executes uploaded project code or runs `npm install` on uploaded projects.

---

## Problem Statement

Developers can unknowingly introduce SQL injection, command injection, unsafe `eval()`, XSS, and hardcoded credentials into Node.js applications. Static analyzers such as Semgrep catch many of these patterns, but raw CLI output is often terse and difficult for junior developers to interpret and remediate safely. SecureLens unifies hardened archive ingestion, background scanning, multi-user triage, and context-specific AI remediation guidance in one developer-focused interface.

---

## Key Features

### Implemented & Verified

- **Multi-user authentication & authorization:** Registration, login, logout, session persistence (`GET /api/auth/me`), **Argon2id** password hashing, HttpOnly server-managed PostgreSQL sessions, session ID rotation on login, Origin + `X-CSRF-Token` CSRF protection, and `express-rate-limit` on auth routes.
- **Strict per-user data isolation:** Every project, scan, finding, AI insight, and dashboard metric is scoped to the authenticated user at the PostgreSQL/Prisma query level (returning `404` for unowned or nonexistent UUIDs).
- **Hardened ZIP upload & streaming extraction:** Pre-upload UUID and project-ownership validation before Multer writes to disk, UUID server-side filenames, magic-byte validation, and streaming `yauzl` extraction enforcing ZIP-slip/path-traversal checks, null-byte rejection, symlink/special-file rejection, encrypted-entry rejection, entry-count caps, and live decompressed size/ratio limits.
- **Asynchronous Semgrep scanning:** Redis 7 + BullMQ (`securelens-scans`) queue and dedicated worker running **Semgrep CLI** (`spawn`, `shell: false`) with sanitized environment, private per-scan `0o700` temp directory, `--timeout` & `--max-target-bytes` flags, `p/default` plus custom local rules (`apps/api/rules/securelens-security.yml`), and safe `UnrecoverableError` handling.
- **Secret redaction & DB protection:** High-confidence pattern, assignment, dotenv, and Semgrep secret-metadata redaction runs both **before PostgreSQL persistence** (`codeSnippet` and `description`) and **before Gemini prompts**.
- **AI vulnerability explanations & suggested fixes:** Official `@google/genai` SDK via BullMQ queues (`ai-explanation`, `ai-fix`) and dedicated worker, strict `.strict()` Zod JSON validation, atomic transactional slot claiming (`INSERT ... ON CONFLICT DO NOTHING` + `SELECT ... FOR UPDATE`), independent explanation/fix caching, automatic frontend polling (`1s` initial, `1.5s` interval, `90s` ceiling), and URL-persisted active AI tab (`aiTab`).
- **Triage & Security Command Center UI:** Public landing page (`/`), login (`/login`), signup (`/signup`), protected workspace (`/dashboard`, `/projects`, `/projects/new`, `/projects/[id]`, `/scans`, `/scans/[id]`, `/findings`), dark-first `Geist` + `Geist Mono` design system, HTTP security headers in both Express (Helmet) and Next.js (`next.config.ts`).

### Planned / Not Yet Implemented

- Cloud production deployment (currently verified locally with Docker Compose for PostgreSQL/Redis and Node.js processes).
- Automated Playwright/end-to-end browser test suite and demo video/screenshots.
- Redis-backed rate-limit store for multi-instance horizontal scaling.
- Containerized/non-root OS sandboxing and outbound network isolation for Semgrep workers (with vendored rulesets).
- Password reset / email verification flows and OpenRouter provider implementation (provider abstraction exists).
- TTL cleanup job for `uploads/` archives and pagination on `GET /api/projects`.
- Major-version upgrades to clear remaining transitive/major `npm audit --omit=dev` advisories (`zod`, `next`/`postcss`, `prisma`).

---

## Technology Stack

Versions reflect `package.json`, `apps/api/package.json`, and `apps/web/package.json`:

| Layer                  | Technology                                                                                                                                               |
| :--------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Frontend**           | Next.js `^15.2.3` (installed `15.5.31`), React `^19.0.0`, TypeScript `^5.8.2`, Tailwind CSS `^4.3.5`, `lucide-react` `^1.96.0`, `clsx`, `tailwind-merge` |
| **Backend**            | Node.js `>=20`, Express `^4.21.2`, TypeScript `^5.8.2`, Zod `^3.24.2`, Helmet `^8.1.0`, CORS `^2.8.5`, `cookie-parser`, `argon2`, `express-rate-limit`   |
| **Database & ORM**     | PostgreSQL `16-alpine` (Docker Compose), Prisma `^6.19.3` / `@prisma/client` `^6.5.0`                                                                    |
| **Queue & Workers**    | Redis `7-alpine` (Docker Compose), BullMQ `^6.9.3`, `ioredis` `^6.2.0`                                                                                   |
| **Uploads & Archives** | Multer `^2.5.0`, `yauzl` `^3.4.0` (`archiver` `^8.0.0` in `devDependencies` for tests)                                                                   |
| **Security Scanner**   | Semgrep CLI `1.190.0` (`p/default` + `apps/api/rules/securelens-security.yml` + `js-security-fallback.yml`)                                              |
| **AI Provider**        | Official Google Gen AI SDK `@google/genai` `^3.12.0` (configurable via `GEMINI_MODEL`)                                                                   |
| **Testing & Tooling**  | Vitest `^5.1.2`, Supertest `^7.3.2`, ESLint `^9.22.0`, `typescript-eslint` `^8.26.1`, Prettier `^3.5.3`, `tsx` `^4.19.3`                                 |

---

## Architecture Overview

```mermaid
flowchart LR
  User["Browser"] --> Web["Next.js Web App<br/>(apps/web :3000)"]
  Web -->|REST + HttpOnly Cookie + X-CSRF-Token| API["Express API<br/>(apps/api :4000)"]
  API --> DB[("PostgreSQL 16<br/>Prisma ORM")]
  API -->|UUID .zip| Uploads[("uploads/")]
  API -->|Enqueue Jobs| Redis[("Redis 7<br/>BullMQ")]

  Redis --> ScanWorker["Scan Worker<br/>(securelens-scans)"]
  Uploads --> ScanWorker
  ScanWorker -->|Streaming yauzl| Storage[("storage/ (temp)")]
  ScanWorker -->|spawn shell:false| Semgrep["Semgrep CLI"]
  Semgrep -->|Redacted JSON Findings| ScanWorker
  ScanWorker -->|Persist Findings| DB

  Redis --> AIWorker["AI Worker<br/>(ai-explanation, ai-fix)"]
  Uploads --> AIWorker
  AIWorker -->|Redacted Context| Gemini["Google Gemini API<br/>(@google/genai)"]
  Gemini -->|Zod-Validated JSON| AIWorker
  AIWorker -->|Cache AIInsight| DB
```

Additional documentation:

- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) — system architecture and design trade-offs
- [docs/AI_DESIGN.md](docs/AI_DESIGN.md) — prompt engineering, redaction, Zod validation, and caching
- [docs/TECHNICAL_WALKTHROUGH.md](docs/TECHNICAL_WALKTHROUGH.md) — engineering walkthrough & Q&A
- [docs/DEMO_SCRIPT.md](docs/DEMO_SCRIPT.md) — demonstration storyboard

---

## Project Directory Structure

```text
securelens/
├── apps/
│   ├── api/
│   │   ├── rules/
│   │   │   ├── js-security-fallback.yml      # Offline fallback Semgrep rules
│   │   │   └── securelens-security.yml       # Custom mysql2 SQLi & hardcoded credential rules
│   │   ├── src/
│   │   │   ├── ai/                           # Gemini provider, prompts, redaction, context, Zod schemas
│   │   │   ├── config/                       # Zod env validation & Prisma client singleton
│   │   │   ├── controllers/                  # REST handlers (auth, project, scan, ai, dashboard, health)
│   │   │   ├── middleware/                   # Auth/CSRF, rate limits, pre-upload check, Multer, errors
│   │   │   ├── queues/                       # BullMQ producers (scan, ai-explanation, ai-fix)
│   │   │   ├── repositories/                 # User-scoped Prisma data access layer
│   │   │   ├── routes/                       # Express routers
│   │   │   ├── services/                     # auth, archive, semgrep, scan orchestration
│   │   │   ├── utils/                        # AppError classes, response helpers, asyncHandler
│   │   │   ├── validators/                   # Zod request validation schemas
│   │   │   └── workers/                      # Independent scan.worker.ts & ai.worker.ts
│   │   ├── tests/                            # Unit & PostgreSQL integration test suites
│   │   ├── vitest.config.ts
│   │   └── vitest.integration.config.ts
│   └── web/
│       ├── next.config.ts                    # Security headers (CSP, X-Frame-Options, nosniff, etc.)
│       └── src/
│           ├── app/                          # /, /login, /signup, /dashboard, /projects, /scans, /findings
│           ├── components/                   # auth, landing, layout, dashboard, projects, scans, findings, ai, ui
│           └── lib/                          # API client (credentials + in-memory CSRF), types, utils
├── packages/
│   └── shared/src/index.ts                   # Shared TypeScript DTOs & enums
├── prisma/
│   ├── schema.prisma                         # User, Session, Project, Scan, Finding, AIInsight
│   └── migrations/                           # 4 applied non-destructive SQL migrations
├── docs/                                     # Architecture, AI design, walkthrough, demo script
├── docker-compose.yml                        # PostgreSQL 16 & Redis 7 (bound to 127.0.0.1)
├── uploads/                                  # Runtime uploaded ZIPs (contents gitignored)
├── storage/                                  # Temporary scan workspaces (contents gitignored)
├── .env.example                              # Safe environment variable template
└── package.json                              # npm workspaces root scripts
```

---

## How the Pipelines Work

### Semgrep Scanning Pipeline

1. Authenticated user submits a `.zip` file to `POST /api/projects/:id/scans` with valid `Origin` and `X-CSRF-Token`.
2. Middleware checks authentication, CSRF, `:id` UUID format (`422`), and project ownership (`404`) **before** Multer saves bytes to disk.
3. Multer stores the archive under `UPLOAD_DIR` using a generated UUID filename; magic bytes are verified.
4. A `Scan` row (`PENDING`) is persisted and a deterministic BullMQ job (`scan-<scanId>`) is enqueued (`202 Accepted`).
5. `scan.worker.ts` updates status to `RUNNING`, extracts securely via streaming `yauzl`, and spawns `semgrep scan` (`shell: false`, sanitized env, private `0o700` temp dir, `--timeout`, `--max-target-bytes`, `--metrics=off`, `--no-git-ignore`).
6. Output JSON is parsed, local rule IDs normalized (no filesystem path leakage), file paths converted to project-relative paths, secrets redacted from `codeSnippet` and `description`, deduplicated, and committed in a Prisma transaction (`COMPLETED` or sanitized `FAILED`). Temp directories are removed in `finally`.

### Gemini AI Explanation & Fix Pipeline

1. User clicks **Generate explanation** or **Generate fix** in `/findings` (`aiTab=explanation|fix`).
2. Backend checks ownership, returns `200 { cached: true }` if already completed for the current prompt version, or atomically claims a slot via `INSERT ... ON CONFLICT DO NOTHING` + `SELECT ... FOR UPDATE` and enqueues a job (`202`).
3. `ai.worker.ts` extracts bounded line-numbered context around the flagged line (reading only the single file from the stored archive if the temp workspace was cleaned up), applies secret redaction, wraps untrusted code in clear `<untrusted_code_context>` tags, calls `@google/genai` with JSON schema output, validates with strict Zod schemas, and saves independently (`explanation` never overwrites `fix`).
4. Frontend (`AIPanel.tsx`) starts automatic chained polling (`1s` initial check, `1.5s` interval, `90s` timeout ceiling) immediately upon `202`, stops on terminal state, shows toast notifications on completion/failure, and retains the selected AI tab across refreshes via URL query parameters.

---

## Authentication & Authorization Architecture

- **Password hashing:** `argon2id` (`memoryCost: 19_456` KiB, `timeCost: 2`, `parallelism: 1`). Timing-safe dummy verification runs when an email does not exist.
- **Sessions:** 256-bit opaque random token in an `HttpOnly`, `SameSite=Lax`, `Secure` (in production) cookie (`securelens_session`). Only `HMAC-SHA256(SESSION_SECRET, rawToken)` is stored in `sessions`. Login rotates the session ID; logout deletes the DB row.
- **CSRF defense:** `Origin`/`Referer` verification against `FRONTEND_URL` on all mutations plus a per-session `X-CSRF-Token` header held strictly in JavaScript memory (never `localStorage` or `sessionStorage`).
- **Database ownership:** `Project.userId` links projects to users (`ON DELETE CASCADE`). Legacy pre-auth projects remain `user_id = NULL` so they are preserved without being silently assigned to any account, and are inaccessible to regular users.

---

## Database Schema Overview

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
    enum status "PENDING|RUNNING|COMPLETED|FAILED"
    int total_findings
  }
  Finding {
    uuid id PK
    uuid scan_id FK
    string rule_id
    enum severity "ERROR|WARNING|INFO"
    enum status "OPEN|RESOLVED|IGNORED"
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

Migrations live in `prisma/migrations/` and run non-destructively via `npm run db:migrate:deploy`.

---

## API Endpoint Documentation

### Public Endpoints

| Method | Endpoint                 | Purpose                                                                     |
| :----- | :----------------------- | :-------------------------------------------------------------------------- |
| `GET`  | `/health`, `/api/health` | Service health check                                                        |
| `POST` | `/api/auth/register`     | Create user account (rate-limited, Argon2id, returns `{ user, csrfToken }`) |
| `POST` | `/api/auth/login`        | Authenticate, rotate session ID, set HttpOnly cookie (rate-limited)         |

### Authenticated Endpoints (Require Session Cookie; Mutations Require `Origin` + `X-CSRF-Token`)

| Method  | Endpoint                       | Purpose                                                                   |
| :------ | :----------------------------- | :------------------------------------------------------------------------ |
| `GET`   | `/api/auth/me`                 | Return current user & session-bound `csrfToken`                           |
| `POST`  | `/api/auth/logout`             | Invalidate server session and clear cookie                                |
| `POST`  | `/api/projects`                | Create project owned by authenticated user                                |
| `GET`   | `/api/projects`                | List authenticated user's projects with scan stats                        |
| `GET`   | `/api/projects/:id`            | Get owned project details & scan history (`404` if unowned)               |
| `POST`  | `/api/projects/:id/scans`      | Upload `.zip` archive (`multipart/form-data`, field `file`), return `202` |
| `GET`   | `/api/scans/:id`               | Get owned scan status & metadata                                          |
| `GET`   | `/api/scans/:id/findings`      | Paginated findings (`page`, `limit`, `severity`, `status`, `filePath`)    |
| `PATCH` | `/api/findings/:id`            | Update finding status (`OPEN`, `RESOLVED`, `IGNORED`)                     |
| `POST`  | `/api/findings/:id/ai/explain` | Return cached explanation (`200`) or enqueue generation (`202`)           |
| `POST`  | `/api/findings/:id/ai/fix`     | Return cached fix (`200`) or enqueue generation (`202`)                   |
| `GET`   | `/api/findings/:id/ai`         | Retrieve persisted AI insights and per-operation statuses                 |
| `GET`   | `/api/dashboard/stats`         | Aggregated stats scoped strictly to authenticated user                    |

---

## Local Setup & Startup

### Prerequisites

- **Node.js `>=20`** and **npm `>=10`**
- **Docker** & **Docker Compose** (or local PostgreSQL 16 + Redis 7)
- **Semgrep CLI** (`brew install semgrep` or `pipx install semgrep`)
- **Google Gemini API key** (optional; AI endpoints return `503` if unset)

### Installation

```bash
git clone https://github.com/dheeraj17082005/SecureLens.git
cd SecureLens
npm install
cp .env.example .env
```

Edit `.env` with your local credentials:

- Set `DATABASE_URL`, `POSTGRES_PASSWORD`, and `REDIS_URL`.
- Generate a strong `SESSION_SECRET`:
  ```bash
  node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
  ```
- Optionally set `GEMINI_API_KEY` and `GEMINI_MODEL` (see `.env.example` for all variables).

### Start Infrastructure & Migrate Database

```bash
npm run infra:up            # Starts PostgreSQL 16 & Redis 7 bound to 127.0.0.1
npm run db:generate         # Generates Prisma Client
npm run db:migrate:deploy   # Applies all 4 SQL migrations non-destructively
npm run build:shared        # Builds @securelens/shared types
```

### Start Services (4 terminals)

```bash
npm run dev:api             # Express API      → http://localhost:4000
npm run dev:worker          # Semgrep Worker   → listens on securelens-scans
npm run dev:ai-worker       # AI Worker        → listens on ai-explanation, ai-fix
npm run dev:web             # Next.js Frontend → http://localhost:3000
```

Production build commands:

```bash
npm run build               # Builds shared, api, and web
npm run start:worker        # Compiled scan worker
npm run start:ai-worker     # Compiled AI worker
```

---

## Testing & Verification

```bash
npm run db:validate         # Validate Prisma schema
npm run typecheck           # Strict TypeScript check across all workspaces
npm run lint                # ESLint across monorepo
npm run format:check        # Prettier verification
npm run test:api            # Unit tests (archive, Semgrep, AI redaction/prompts, API, queue)
npm run test:integration    # Full PostgreSQL 16 + Argon2id + Semgrep + CSRF + User A/B isolation suite
npm run build               # Production builds for shared, api, and web
```

Most recent verified results on the local environment:

- `npm run typecheck`, `npm run lint`, `npm run format:check`: passed (`0` errors, `0` warnings).
- `npm run test:api`: `6/6` test files, `55/55` tests passed (including live Semgrep CLI tests and optional Gemini API smoke test).
- `npm run test:integration`: `1/1` file, `7/7` integration tests passed against PostgreSQL 16 (unauthenticated `401` checks, Argon2id hash, duplicate email `409`, wrong password `401`, session rotation, CSRF/Origin `403`, User A end-to-end project/ZIP/Semgrep/findings/AI/stats, User B empty workspace & `404` isolation, expired session/logout `401`, login rate limit `429`).
- `npm run build`: succeeded (`11/11` Next.js static pages generated).

---

## Security Features & Known Limitations

**Implemented safeguards:** Argon2id password hashing, HttpOnly/SameSite/Secure session cookies, HMAC-hashed DB tokens, Origin + `X-CSRF-Token` validation, query-level user isolation, pre-upload validation, streaming ZIP-bomb/ZIP-slip/symlink/encryption checks, `spawn(..., { shell: false })`, sanitized env + private `0o700` Semgrep temp dir, secret redaction before DB storage and before Gemini prompts, sanitized persisted errors, strict Zod validation, Helmet & Next.js security headers.

**Known limitations:**

- Semgrep worker currently runs on the host OS rather than inside an unprivileged, network-isolated container.
- Rate limiting uses `express-rate-limit`'s default in-memory store (replace with Redis store for multi-instance deployments).
- Uploaded ZIPs in `uploads/` are retained for on-demand AI context extraction and do not yet have an automated TTL cleanup job.
- `npm audit --omit=dev` retains advisories requiring major-version upgrades (`zod`, `next`/`postcss`, `prisma`).
- Heuristic secret redaction cannot guarantee detection of every custom or obfuscated secret format.

---

## Deployment Status & Production Docker

SecureLens includes a verified **production Docker Compose stack** ([docker-compose.prod.yml](docker-compose.prod.yml)) with multi-stage non-root images, internal-only PostgreSQL 16 & Redis 7 (authenticated), a one-shot `prisma migrate deploy` runner, persistent named volumes, heartbeat-based worker health checks, and Caddy reverse proxy for automatic HTTPS.

- **Local ARM64 Docker verification:** All 8 services (`postgres`, `redis`, `migrate`, `api`, `scan-worker`, `ai-worker`, `web`, `caddy`) built and passed end-to-end testing natively on `linux/arm64` — including Semgrep `1.190.0` scanning, live Gemini explanation + fix generation, user isolation, container-recreation persistence, and clean log secret checks.
- **Cloud deployment status:** **Not yet deployed to Oracle Cloud.** Follow the complete step-by-step guide in [DEPLOYMENT.md](DEPLOYMENT.md) for provisioning and deploying to an OCI Always Free Ubuntu ARM64 Ampere A1 VM.

### Production Docker Quick Start

```bash
cp .env.production.example .env.production
chmod 600 .env.production
# Fill in SITE_ADDRESS, FRONTEND_URL, SESSION_SECRET, POSTGRES_PASSWORD, REDIS_PASSWORD, GEMINI_API_KEY
docker compose -f docker-compose.prod.yml --env-file .env.production up -d --build
```

See [DEPLOYMENT.md](DEPLOYMENT.md) for firewall rules, database backup/restore commands, logs, troubleshooting, and verified ARM64 image sizes.

---

## Author

Built by **Dheeraj Kumar** ([github.com/dheeraj17082005](https://github.com/dheeraj17082005)) — SecureLens AI-Powered Code Security Scanning Platform.
