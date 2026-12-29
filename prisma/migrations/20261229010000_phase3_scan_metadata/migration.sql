-- Phase 3: Scan archive reference and Semgrep finding metadata columns

ALTER TABLE "scans"
  ADD COLUMN "archive_key" VARCHAR(512),
  ADD COLUMN "archive_size" INTEGER;

ALTER TABLE "scans"
  ADD CONSTRAINT "scans_archive_size_positive" CHECK ("archive_size" IS NULL OR "archive_size" > 0);

ALTER TABLE "findings"
  ADD COLUMN "end_line" INTEGER,
  ADD COLUMN "column" INTEGER,
  ADD COLUMN "end_column" INTEGER,
  ADD COLUMN "code_snippet" TEXT,
  ADD COLUMN "cwe" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN "owasp" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN "confidence" VARCHAR(64),
  ADD COLUMN "metadata" JSONB;
