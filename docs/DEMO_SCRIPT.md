# SecureLens — Demo Video Script & Recording Guide

> **Recording status:** Script and storyboard prepared. **No `.mp4` video has been recorded yet** because automated screen capture was unavailable in this build environment. Record manually into `demo/securelens-demo.mp4` following the instructions below.

**Target Duration:** ~4:15–4:30 (concise, technically focused, live product only — no fake findings or mock screens).

---

## Pre-Recording Checklist

1. **Infrastructure running & healthy:**
   ```bash
   colima start
   npm run infra:up
   docker-compose ps          # confirm postgres & redis are healthy
   npm run db:migrate:deploy
   ```
2. **Environment configured in `.env`:**
   - Valid `DATABASE_URL`, `REDIS_URL`, `FRONTEND_URL=http://localhost:3000`.
   - Valid `GEMINI_API_KEY` and `GEMINI_MODEL=gemini-3.8-flash` (verify AI live before recording!).
   - `SEMGREP_CONFIGS=p/default`.
3. **Verify Semgrep is accessible:** `HOME=/tmp semgrep --version` (`1.190.0`).
4. **Start all 4 processes** in separate terminals (keep terminals off-screen during recording so no `.env` values appear):
   ```bash
   npm run dev:api
   npm run dev:worker
   npm run dev:ai-worker
   npm run dev:web
   ```
5. **Prepare a clean Node.js demo ZIP** containing harmless intentional vulnerabilities (SQL injection via template literal, `child_process.exec`, `eval()`, plus a safe parameterized query). Never use real secrets or private code.
6. **Verify end-to-end once before recording:** upload succeeds (`202`), scan reaches `COMPLETED`, findings appear, and AI explanation + fix return real structured output.
7. **Clean browser window:** hide bookmarks bar, extra tabs, notifications, and personal info. Set zoom to 100% at `1440×900` (16:9).

---

## Storyboard & Narration

### 0:00–0:20 — Introduction

- **Screen:** Start on SecureLens Overview (`http://localhost:3000`).
- **Action:** Hold briefly so the dark Security Command Center shell and logo read clearly.
- **Narration:**
  > "Hi — this is SecureLens, an AI-powered code security scanning platform. It helps developers upload Node.js projects, run real Semgrep static analysis asynchronously, understand vulnerabilities in context, and review AI-suggested fixes."

### 0:20–0:50 — Security Overview Dashboard

- **Screen:** `/` (`Security overview`).
- **Action:** Point to posture summary banner, 5 metric tiles, severity distribution bar (`Error` / `Warning` / `Info`), recent scan activity table, and the live green **API Engine · Online** indicator in the sidebar.
- **Narration:**
  > "Everything on this dashboard comes directly from PostgreSQL via the Express REST API — project counts, scan outcomes, severity distribution, and recent scan activity. There are no fabricated metrics or risk scores."

### 0:50–1:20 — Project Creation & Secure ZIP Upload

- **Screen:** Click **New scan** → `/projects/new`.
- **Action:**
  1. Step 1: Enter project name (e.g. `demo-node-api`) and short description → click **Continue to upload**.
  2. Step 2: Drag and drop the vulnerable Node.js `.zip` archive (show filename + file size preview).
  3. Step 3: Click **Start security scan**.
- **Narration:**
  > "Creating a project and uploading a ZIP archive is a staged flow. On the backend, Multer stores the archive outside any public directory under a random UUID filename, verifies ZIP magic bytes, creates a Pending scan record, and enqueues a BullMQ job — returning HTTP 202 immediately without blocking."

### 1:20–2:00 — Asynchronous Scan Execution & Semgrep

- **Screen:** Redirected automatically to `/scans/<scanId>`.
- **Action:** Let the viewer see `Pending` → `Running` → `Completed` polling every 3 seconds, then show metadata, duration, and the severity breakdown bar. Click **Inspect findings**.
- **Narration:**
  > "A dedicated BullMQ worker consumes the job from Redis, safely extracts the ZIP using streaming validation to block ZIP-slip, symlinks, and ZIP bombs, and invokes Semgrep CLI with `shell: false` and a sanitized environment. Once Semgrep returns structured JSON, findings are normalized to relative paths and persisted atomically in PostgreSQL."

### 2:00–2:45 — Vulnerability Investigation Workspace

- **Screen:** `/findings?scanId=<scanId>` split-pane workspace.
- **Action:** Filter by severity (`Error` / `Warning` / `All`), click the `child_process` (`CWE-78`) or SQL injection (`node-postgres-sqli`) finding. Highlight rule ID, severity pill, file path, line number, CWE/OWASP tags, and Semgrep description.
- **Narration:**
  > "In the Findings workspace, engineers can filter by severity, status, or file path and inspect each issue in a split-pane view. Note that only project-relative paths are stored — never server filesystem paths."

### 2:45–3:40 — AI Explanation & Suggested Fix

- **Screen:** Right pane **AIPanel** on the selected real finding.
- **Action:**
  1. Click **Generate explanation** → show queued/generating state → show completed plain-language explanation, context analysis, attack scenario, impact, and recommendation.
  2. Switch to **AI Suggested Fix** tab → click **Generate fix** → show side-by-side **Before (vulnerable)** / **After (suggested)** diff, rationale, and copy-code button.
  3. Briefly point to the label: _"AI-generated suggestion — review before applying."_
  4. Mention secret redaction & caching (clicking again reuses PostgreSQL cache without another Gemini request).
- **Narration:**
  > "When we request an explanation or fix, the AI worker pulls only the flagged lines and a bounded window of surrounding code, redacts secrets before anything leaves the server, and calls Google Gemini with structured JSON output validated by Zod. Results are cached per finding in PostgreSQL so repeated views don't hit the API again. Fixes are strictly suggestions — uploaded source files are never modified automatically."

### 3:40–4:10 — Finding Status Management

- **Screen:** Finding status dropdown (`Open` → `Resolved`).
- **Action:** Change status to `Resolved`, show confirmation toast, refresh the browser page, confirm status stays `Resolved`. Briefly switch back to **Overview** (`/`) to show updated persisted data.
- **Narration:**
  > "Triage updates go through `PATCH /api/findings/:id`. Changes are shown only after PostgreSQL confirms the write, and refreshing the page preserves the resolved state."

### 4:10–4:30 — Closing

- **Screen:** Hold briefly on `/` or `/findings`.
- **Narration:**
  > "That's SecureLens: defensive ZIP ingestion, real Semgrep analysis via Redis and BullMQ, PostgreSQL persistence, secret-redacted Gemini explanations and fixes, and a clean developer-first security workspace. Thanks for watching."

---

## How to Record Manually (macOS)

1. Press `Cmd + Shift + 5` (built-in macOS Screenshot/Recording bar) or open **OBS Studio**.
2. Choose **Record Selected Portion** covering your clean `1440×900` Chrome window.
3. Select your microphone in **Options** (or record silent video + voiceover separately).
4. Save the final MP4 to: `demo/securelens-demo.mp4` (convert `.mov` to `.mp4` if needed with `ffmpeg -i input.mov -vcodec h264 -acodec aac demo/securelens-demo.mp4`).
5. Optional screenshots to save under `docs/screenshots/`:
   - `dashboard.png`
   - `new-scan-upload.png`
   - `scan-detail.png`
   - `findings-workspace.png`
   - `ai-explanation.png`
   - `ai-fix-diff.png`
