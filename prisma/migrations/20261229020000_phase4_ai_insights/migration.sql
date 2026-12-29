-- Phase 4: Extend ai_insights for separate explanation/fix generation states,
-- structured vulnerability intelligence fields, provider metadata, and caching.

ALTER TYPE "AIInsightGenerationStatus" ADD VALUE IF NOT EXISTS 'NOT_GENERATED' BEFORE 'PENDING';

ALTER TABLE "ai_insights"
  ADD COLUMN "context_analysis" TEXT,
  ADD COLUMN "recommendation" TEXT,
  ADD COLUMN "changes" JSONB,
  ADD COLUMN "additional_notes" TEXT,
  ADD COLUMN "explanation_status" "AIInsightGenerationStatus" NOT NULL DEFAULT 'PENDING',
  ADD COLUMN "fix_status" "AIInsightGenerationStatus" NOT NULL DEFAULT 'PENDING',
  ADD COLUMN "provider" VARCHAR(64),
  ADD COLUMN "model" VARCHAR(128),
  ADD COLUMN "prompt_version" VARCHAR(32),
  ADD COLUMN "explanation_generated_at" TIMESTAMP(3),
  ADD COLUMN "fix_generated_at" TIMESTAMP(3),
  ADD COLUMN "explanation_error_code" VARCHAR(64),
  ADD COLUMN "explanation_error_message" TEXT,
  ADD COLUMN "fix_error_code" VARCHAR(64),
  ADD COLUMN "fix_error_message" TEXT,
  ADD COLUMN "source_context_available" BOOLEAN,
  ADD COLUMN "secrets_redacted_count" INTEGER NOT NULL DEFAULT 0;

-- Migrate existing untouched defaults to NOT_GENERATED (after enum value commit in Postgres).
-- Safe for existing rows: only newly created insights start at NOT_GENERATED via application logic
-- or after running a follow-up migration.
CREATE INDEX "ai_insights_explanation_status_idx" ON "ai_insights"("explanation_status");
CREATE INDEX "ai_insights_fix_status_idx" ON "ai_insights"("fix_status");

