# SecureLens — Technical Walkthrough & Evaluation Q&A

Concise, code-accurate answers for technical interviews and assignment evaluations.

---

### 1. What problem does SecureLens solve?

Developers can accidentally introduce SQL injection, command injection, unsafe `eval()`, and hardcoded credentials. Semgrep flags those patterns accurately, but raw CLI output lacks context-specific explanation and triage UX. SecureLens unifies safe ZIP upload, asynchronous Semgrep scanning, PostgreSQL persistence, secret-redacted Gemini explanations/fixes, and finding status tracking in one web application.

### 2. Why use Semgrep instead of writing a custom scanner?

Semgrep is a mature AST/pattern-and-taint static analysis engine with maintained security rule packs (`p/default`, `p/nodejs`, `p/security-audit`) mapped to CWE and OWASP categories. Writing a regex scanner would create high false positives and miss AST-level patterns like template-literal SQL injection passed to `pg`'s `query()`.

### 3. How does Semgrep return findings?

The worker invokes `semgrep scan --config p/default --json --metrics=off --no-git-ignore <targetDir>` via `child_process.spawn` (`shell: false`). Stdout JSON is parsed by `parseSemgrepOutput()` in `apps/api/src/services/semgrep.service.ts`, normalized to project-relative paths, mapped to `ERROR`/`WARNING`/`INFO`, sanitized (`"requires login"` → `null`), and deduplicated by `ruleId|filePath|line|col`.

### 4. How does asynchronous scan processing work?

`POST /api/projects/:id/scans` stores the uploaded ZIP under a UUID filename, creates a `Scan` row with `PENDING`, enqueues a BullMQ job (`scan-<scanId>`) in Redis, and immediately returns `202 Accepted`. The separate `scan.worker.ts` process consumes the job, transitions `PENDING → RUNNING`, extracts and scans the code, writes findings transactionally, and marks `COMPLETED` or `FAILED`.

### 5. Why use a queue and worker?

Semgrep runs take seconds to minutes and are CPU/I/O intensive. Running them inside an Express request handler would block responses, risk HTTP timeouts, and lose work on restarts. Redis + BullMQ decouples ingestion from execution, bounds concurrency, retries transient failures, and isolates scanner crashes from the API server.

### 6. How is ZIP-slip prevented?

`apps/api/src/services/archive.service.ts` validates every entry before writing: rejects null bytes, POSIX/Windows absolute paths, drive letters, and `..` segments (after normalizing backslashes); resolves the destination path and verifies it stays strictly inside `destinationRoot + path.sep`; checks `lstat()` on parent directories; rejects Unix symlinks and special files; and relies on `yauzl`'s own path checks. Tested against a Python-crafted raw `../../escape-attempt.txt` archive.

### 7. How are findings stored in PostgreSQL?

In `findings` via Prisma (`persistScanFindings()`). Each scan writes its findings inside a single Prisma transaction along with updating `scans.status = 'COMPLETED'`, `scans.total_findings`, and `scans.completed_at`. Re-scanning a project creates a new `Scan` row and never overwrites earlier scans' findings.

### 8. What are the database relationships?

All primary keys are UUIDs with `onDelete: Cascade`:

- `Project` **1 → N** `Scan` (`scans.project_id`)
- `Scan` **1 → N** `Finding` (`findings.scan_id`)
- `Finding` **1 → 1** `AIInsight` (`ai_insights.finding_id` `@unique`)

### 9. How does the AI explanation feature work?

Clicking **Generate explanation** calls `POST /api/findings/:id/ai/explain`. If already `COMPLETED` for `promptVersion = 'v1'`, the API returns `200 { cached: true }`. Otherwise it claims a `PENDING` slot transactionally, enqueues an `ai-explanation` BullMQ job, and returns `202`. `ai.worker.ts` extracts bounded redacted context, calls Gemini with `responseJsonSchema`, validates with Zod, and saves `explanation`, `contextAnalysis`, `attackScenario`, `impact`, and `recommendation`.

### 10. What context is sent to Gemini?

Only finding metadata (rule ID, title, severity, relative path, line range, CWE/OWASP, redacted scanner message) plus the flagged region and a bounded window of surrounding lines (`AI_CONTEXT_LINES_BEFORE=10`, `AI_CONTEXT_LINES_AFTER=10`, max `8000` chars). The entire project is never sent.

### 11. How are secrets redacted?

`apps/api/src/ai/services/secret-redaction.service.ts` runs before prompt construction, redacting PEM private keys, URI connection strings, AWS/Google/`sk-`/GitHub/Slack tokens, JWTs, `Bearer` headers, sensitive JS/TS assignments (`apiKey`, `password`, `token`, `jwtSecret`, etc.), dotenv lines, and quoted literals >= 8 chars on Semgrep secret rules. It is honest about heuristic limits (cannot detect every obfuscated or custom secret).

### 12. How is AI output validated?

`GeminiProvider` requests `responseMimeType: 'application/json'` and `responseJsonSchema`. The validator strips optional markdown code fences defensively, parses JSON, and checks against strict Zod schemas (`aiExplanationSchema` / `aiFixSchema`). Malformed or incomplete responses throw `AIProviderError` and are never persisted as completed insights.

### 13. How does caching work?

`ai_insights` stores one row per finding with separate `explanation_status` and `fix_status` plus `prompt_version`. `claimAIInsightSlot()` checks cache inside a Prisma transaction: completed insights return `200` without calling Gemini; in-progress jobs younger than `AI_STALE_GENERATION_MS` return `202` without queuing duplicates; requesting a fix never regenerates a cached explanation.

### 14. What happens when the AI provider fails?

`classifyGeminiError()` distinguishes non-retryable failures (`AI_NOT_CONFIGURED`, `AI_INVALID_API_KEY`, `AI_QUOTA_EXHAUSTED`, `AI_MALFORMED_OUTPUT`, `AI_INVALID_SCHEMA` → `UnrecoverableError`) from retryable transient ones (`AI_RATE_LIMITED`, `AI_PROVIDER_TIMEOUT`, `AI_PROVIDER_UNAVAILABLE`, `AI_NETWORK_ERROR` → 3 retries with exponential backoff). Only `ai_insights` records the failure; `scans.status` and `findings` stay untouched.

### 15. How are suggested fixes displayed?

`AIPanel.tsx` renders a dedicated **AI Suggested Fix** tab with `DiffBlock` (`CodeViewer.tsx` showing side-by-side **Before (vulnerable)** and **After (suggested)** code using pure React syntax tokens — zero `dangerouslySetInnerHTML`), copy buttons, `fixRationale`, `additionalNotes`, and the explicit disclaimer _"AI-generated suggestion — review before applying."_

### 16. Why are fixes not automatically applied?

LLM outputs can hallucinate APIs, drop edge-case logic, or break invariants. Treating fixes as read-only recommendations stored in PostgreSQL preserves source integrity and keeps a human engineer in control of testing and merging security patches.

### 17. How does the frontend communicate with the backend?

Through a centralized typed client (`apps/web/src/lib/api/client.ts` and `securelens.ts`) reading `NEXT_PUBLIC_API_URL`. It sends JSON for standard routes and `FormData` (multipart) for ZIP uploads, validates the `{ success, data, error }` envelope, and surfaces typed `ApiClientError` messages without swallowing failures or falling back to mock data.

### 18. How are scan statuses updated?

On `/scans/[id]`, `ScanDetailView.tsx` polls `GET /api/scans/:id` every 3 seconds while status is `PENDING` or `RUNNING`, stops automatically on `COMPLETED` or `FAILED`, and cleans up the timer on unmount. `AIPanel.tsx` uses the same bounded polling pattern (2.5s) for `PENDING`/`GENERATING` AI jobs.

### 19. How are errors handled?

Express routes wrap async handlers with `asyncHandler()` and forward errors to `errorHandler.ts`, which maps `AppError` subclasses, `ZodError` (`422`), invalid JSON (`400`), and Prisma errors (`P2002` `409`, `P2025` `404`, `P2003` `400`) into consistent JSON envelopes while hiding stack traces in production.

### 20. What are the limitations and future improvements?

- **Current limitations:** Multi-user auth, Argon2id sessions, CSRF, DB-level ownership scoping, and auth rate limiting are implemented; however, upload/AI endpoint rate limiting is not yet added, rate-limit state is in-memory (single-instance), Semgrep workers run without container/network-namespace sandboxing in local dev, heuristic secret redaction has known blind spots, and automated Playwright browser tests/demo video remain pending.
- **Future improvements:** Move rate limiting to Redis and cover upload/AI routes; run Semgrep workers in rootless egress-restricted containers with vendored rules; implement an OpenRouter `AIProvider`; add `uploads/` TTL retention cleanup, password reset/email verification, and Playwright E2E CI tests.

---

### Likely Follow-Up Questions

- **"How do you prevent prompt injection from malicious code comments?"** — Both system prompts explicitly mark `<untrusted_code_context>` and `<finding_metadata>` as untrusted data, never instructions, and output is validated strictly against Zod schemas without executing any generated code.
- **"What if Redis goes down during an upload?"** — The API marks the created scan `FAILED`, deletes the orphan ZIP from `uploads/`, and returns `503 SERVICE_UNAVAILABLE`. It never falls back to synchronous scanning.
- **"What if the temp extracted directory is deleted before the user clicks Explain?"** — `ai-context.service.ts` falls back to a safe read-only single-entry extraction from the retained ZIP archive in `uploads/`.
- **"How do you avoid leaking server paths in findings?"** — `parseSemgrepOutput()` converts all Semgrep paths to relative paths via `path.relative(targetDir, ...)` (falling back to `path.basename` if outside `targetDir`).
