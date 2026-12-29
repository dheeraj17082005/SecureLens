# SecureLens — Technical Architecture

This document explains the implemented architecture, data flows, security boundaries, and key engineering trade-offs across the SecureLens monorepo.

---

## 1. System Overview

SecureLens is an npm-workspaces monorepo with three packages:

- **`apps/web` (`@securelens/web`):** Next.js 15 App Router frontend ("Security Command Center").
- **`apps/api` (`@securelens/api`):** Express 4 + TypeScript REST API and two independent BullMQ worker processes (`scan.worker.ts` and `ai.worker.ts`).
- **`packages/shared` (`@securelens/shared`):** Shared TypeScript enums, DTOs, and response envelopes consumed by both `web` and `api`.

```mermaid
flowchart TB
  subgraph Client
    Browser["Web Browser"]
  end

  subgraph Frontend["apps/web (:3000)"]
    NextApp["Next.js 15 App Router"]
    APIClient["lib/api/securelens.ts"]
    NextApp --> APIClient
  end

  subgraph Backend["apps/api (:4000)"]
    Express["Express 4 REST API"]
    Middleware["Helmet · CORS · Multer · Zod · ErrorHandler"]
    Services["archive.service · semgrep.service · scan.service · ai.service"]
    Repos["Prisma Repositories"]
    Express --> Middleware --> Services --> Repos
  end

  subgraph Workers["Independent Worker Processes"]
    ScanW["scan.worker.ts"]
    AIW["ai.worker.ts"]
  end

  subgraph Infra["Infrastructure (Docker Compose 127.0.0.1)"]
    PG[("PostgreSQL 16")]
    Redis[("Redis 7 / BullMQ")]
    Uploads[("uploads/ (.zip)")]
    Storage[("storage/ (temp)")]
  end

  subgraph External["External Tools / APIs"]
    Semgrep["Semgrep CLI 1.190.0"]
    Gemini["Google Gemini API"]
  end

  Browser --> NextApp
  APIClient -->|REST| Express
  Repos --> PG
  Express --> Uploads
  Express --> Redis
  Redis --> ScanW
  Redis --> AIW
  ScanW --> Uploads
  ScanW --> Storage
  ScanW -->|spawn shell:false| Semgrep
  ScanW --> PG
  AIW --> Uploads
  AIW --> Gemini
  AIW --> PG
```

---

## 2. Scan Lifecycle

```mermaid
sequenceDiagram
  participant U as Browser
  participant A as Express API
  participant DB as PostgreSQL
  participant Q as Redis / BullMQ
  participant W as Scan Worker
  participant S as Semgrep CLI

  U->>A: POST /api/projects/:id/scans (multipart ZIP)
  A->>A: Validate UUID, .zip ext, MIME, size, magic bytes
  A->>DB: INSERT scan (status=PENDING)
  A->>Q: enqueue jobId="scan-<id>"
  alt Redis unavailable
    A->>DB: UPDATE scan (status=FAILED) + unlink ZIP
    A-->>U: 503 SERVICE_UNAVAILABLE
  else Queued
    A-->>U: 202 Accepted { scanId, status: PENDING }
  end
  Q->>W: Deliver job
  W->>DB: UPDATE scan (status=RUNNING, startedAt)
  W->>W: Streaming secure yauzl extraction
  W->>S: spawn semgrep scan --config p/default --json --metrics=off
  S-->>W: JSON results (stdout)
  W->>W: Parse, normalize relative paths, deduplicate
  W->>DB: Transaction: replace scan findings + COMPLETED + totalFindings
  W->>W: Remove temp extraction dir (finally)
  U->>A: Poll GET /api/scans/:id until terminal state
```

---

## 3. AI Generation Lifecycle

```mermaid
sequenceDiagram
  participant U as Browser
  participant A as Express API
  participant DB as PostgreSQL
  participant Q as Redis / BullMQ (ai-explanation / ai-fix)
  participant W as AI Worker
  participant G as Gemini API

  U->>A: POST /api/findings/:id/ai/explain|fix
  A->>DB: claimAIInsightSlot() (Prisma tx)
  alt Cached & COMPLETED (v1)
    A-->>U: 200 OK { cached: true, status: COMPLETED }
  else Already PENDING/GENERATING
    A-->>U: 202 Accepted { cached: false }
  else Newly claimed
    A->>Q: enqueue jobId="ai-<kind>-<findingId>"
    A-->>U: 202 Accepted { cached: false, jobId }
  end
  Q->>W: Deliver job
  W->>W: Extract bounded context (dir or read-only ZIP entry)
  W->>W: redactSecrets()
  W->>G: generateStructuredJson() (responseJsonSchema)
  G-->>W: JSON string
  W->>W: Strip fences + JSON.parse + Zod strict()
  W->>DB: Persist AIInsight (or mark FAILED without affecting Scan)
  U->>A: Poll GET /api/findings/:id/ai
```

---

## 4. Database Entity Relationships

See the Mermaid ER diagram in [README.md](../README.md#database-schema). Key design properties:

- **UUID primary keys** across all 4 tables (`projects`, `scans`, `findings`, `ai_insights`).
- **Cascade integrity:** Deleting a `Project` deletes its `Scans`, `Findings`, and `AIInsights`.
- **Per-scan isolation:** Each `Scan` owns its own `Finding` rows; re-scanning a project never overwrites earlier scans.
- **Database CHECK constraints:** `total_findings >= 0`, `archive_size > 0`, `line_number >= 1`.
- **Targeted indexes:** `scans(project_id, status)`, `findings(scan_id, severity, status, rule_id)`, `ai_insights(finding_id unique, generation_status, explanation_status, fix_status)`.

---

## 5. Security Boundaries

1. **Archive handling (`archive.service.ts`):**
   - Magic-byte verification before creating a `Scan`.
   - Disk-backed Multer storing outside public web directories with random UUID filenames.
   - Streaming `yauzl` extraction enforcing ZIP-slip containment, absolute-path rejection, `..` traversal rejection, null-byte rejection, symlink/special-file rejection, encrypted-entry rejection, entry-count limit (`10,000`), live decompressed file-size (`25 MB`) and total-size (`200 MB`) checks, and live compression-ratio (`100:1`) checks.
   - Uploaded project code is **never executed** and `npm install` is **never run**.
2. **Process execution (`semgrep.service.ts`):**
   - Uses `child_process.spawn` with argument array and **`shell: false`**.
   - Sanitized environment (`HOME` / `SEMGREP_USER_LOG_FILE` redirected to `os.tmpdir()`; host DB/Gemini/Redis credentials excluded).
   - Bounded stdout/stderr buffers, timeout enforcement (`SIGTERM` → `SIGKILL`), and in-process concurrency limiter.
3. **AI & secrets (`secret-redaction.service.ts`, `ai-context.service.ts`):**
   - Only single-file bounded context is sent; secrets are redacted before prompt construction.
   - Prompt tags untrusted code as data (not instructions).
   - `GEMINI_API_KEY` stays strictly server-side.
4. **Error handling (`errorHandler.ts`):**
   - Centralized handling for `AppError`, `ZodError`, invalid JSON, and Prisma `P2002`/`P2025`/`P2003`. Stack traces and internal details are hidden in production.

---

## 6. Key Architectural Decisions & Trade-offs

| Decision                                       | Rationale                                                                                                                                             | Trade-off                                                                                          |
| :--------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------- |
| **Asynchronous BullMQ workers**                | Semgrep and Gemini take seconds to minutes; blocking HTTP requests risks timeouts and poor UX.                                                        | Requires Redis and running worker processes alongside the API.                                     |
| **No synchronous fallback when Redis is down** | Fails fast with `503` instead of silently overloading API event loop or hiding infrastructure faults.                                                 | Scanning cannot proceed without Redis running.                                                     |
| **Semgrep `p/default` JSON output**            | Maintained community ruleset caught SQLi, command injection, `eval()`, and Express CSRF on our fixture with zero false positive on parameterized SQL. | Slightly slower and larger ruleset than `p/nodejs`; local YAML fallback included for offline runs. |
| **Lazy single-entry ZIP read for AI context**  | Temp extraction directories are deleted right after scan completion to save disk, while uploaded ZIPs remain readable for on-demand AI analysis.      | Slightly slower first AI read vs. keeping unpacked source trees on disk.                           |
| **Provider abstraction (`AIProvider`)**        | Decouples prompt/validation/cache logic from Gemini SDK so OpenRouter or another provider can be added cleanly.                                       | Small wrapper overhead.                                                                            |
| **Transactional caching per finding/kind**     | Prevents duplicate Gemini calls and lets explanation/fix succeed independently.                                                                       | More columns on `ai_insights` than a single JSON blob.                                             |
| **No auto-applied fixes**                      | AI suggestions can introduce bugs or subtle behavior changes; human review is mandatory.                                                              | Requires manual copy/patch by the developer.                                                       |

---

## 7. Known Limitations (Not Implemented)

- **No OS/container sandboxing around Semgrep subprocesses:** Worker runs in the host user context with sanitized env, private per-scan `0o700` temp dir, and `shell: false`; production deployment should isolate workers in dedicated unprivileged containers with restricted egress.
- **No Redis-backed rate-limit store yet:** Auth endpoints use `express-rate-limit` in-memory store (sufficient for single-instance; swap to Redis for horizontal scaling).
- **No HTTP rate limiting on upload or AI trigger endpoints yet.**
- **No OpenRouter runtime provider yet** (only the `AIProvider` interface is in place).
- **No password reset or email verification flow yet.**
