import crypto from 'node:crypto';
import type { AIInsight, AIInsightGenerationStatus, Finding, Prisma, Scan } from '@prisma/client';
import { prisma } from '../config';
import type { AIExplanationOutput, AIFixOutput } from '../ai/types/ai.types';

export type FindingWithScan = Finding & { scan: Scan };

export async function findFindingWithScanById(
  findingId: string,
  userId?: string,
): Promise<FindingWithScan | null> {
  return prisma.finding.findFirst({
    where: userId
      ? {
          id: findingId,
          scan: { project: { userId } },
        }
      : { id: findingId },
    include: { scan: true },
  });
}

export async function findAIInsightByFindingId(findingId: string): Promise<AIInsight | null> {
  return prisma.aIInsight.findUnique({ where: { findingId } });
}

function computeAggregateStatus(
  explanationStatus: AIInsightGenerationStatus,
  fixStatus: AIInsightGenerationStatus,
): AIInsightGenerationStatus {
  if (explanationStatus === 'GENERATING' || fixStatus === 'GENERATING') {
    return 'GENERATING';
  }
  if (explanationStatus === 'PENDING' || fixStatus === 'PENDING') {
    return 'PENDING';
  }
  if (explanationStatus === 'COMPLETED' && fixStatus === 'COMPLETED') {
    return 'COMPLETED';
  }
  if (explanationStatus === 'COMPLETED' || fixStatus === 'COMPLETED') {
    return explanationStatus === 'FAILED' || fixStatus === 'FAILED' ? 'FAILED' : 'COMPLETED';
  }
  if (explanationStatus === 'FAILED' || fixStatus === 'FAILED') {
    return 'FAILED';
  }
  return 'NOT_GENERATED';
}

export type ClaimResult =
  | { state: 'claimed'; insight: AIInsight }
  | { state: 'cached'; insight: AIInsight }
  | { state: 'in_progress'; insight: AIInsight };

/**
 * Atomically checks cache and claims a pending slot for either explanation or fix generation.
 * Uses INSERT ... ON CONFLICT DO NOTHING followed by SELECT ... FOR UPDATE inside a
 * transaction so concurrent requests cannot race into P2002 errors or enqueue duplicate jobs.
 */
export async function claimAIInsightSlot(
  findingId: string,
  kind: 'explanation' | 'fix',
  staleThresholdMs: number,
  promptVersion: string,
): Promise<ClaimResult> {
  return prisma.$transaction(async (tx) => {
    const newId = crypto.randomUUID();
    await tx.$executeRaw`
      INSERT INTO "ai_insights" (
        "id",
        "finding_id",
        "generation_status",
        "explanation_status",
        "fix_status",
        "prompt_version",
        "secrets_redacted_count",
        "created_at",
        "updated_at"
      ) VALUES (
        ${newId}::uuid,
        ${findingId}::uuid,
        'NOT_GENERATED'::"AIInsightGenerationStatus",
        'NOT_GENERATED'::"AIInsightGenerationStatus",
        'NOT_GENERATED'::"AIInsightGenerationStatus",
        ${promptVersion},
        0,
        NOW(),
        NOW()
      )
      ON CONFLICT ("finding_id") DO NOTHING
    `;

    // Serialize concurrent claim attempts for the same finding until transaction commit.
    await tx.$queryRaw`
      SELECT "id"
      FROM "ai_insights"
      WHERE "finding_id" = ${findingId}::uuid
      FOR UPDATE
    `;

    const existing = await tx.aIInsight.findUniqueOrThrow({ where: { findingId } });
    const now = Date.now();

    const currentStatus = kind === 'explanation' ? existing.explanationStatus : existing.fixStatus;
    const hasContent =
      kind === 'explanation' ? Boolean(existing.explanation) : Boolean(existing.fixedCode);

    // Return cached result when already completed for the current prompt version.
    if (currentStatus === 'COMPLETED' && hasContent && existing.promptVersion === promptVersion) {
      return { state: 'cached', insight: existing };
    }

    const isStale = now - existing.updatedAt.getTime() > staleThresholdMs;
    if ((currentStatus === 'PENDING' || currentStatus === 'GENERATING') && !isStale) {
      return { state: 'in_progress', insight: existing };
    }

    const nextExplanationStatus: AIInsightGenerationStatus =
      kind === 'explanation' ? 'PENDING' : existing.explanationStatus;
    const nextFixStatus: AIInsightGenerationStatus =
      kind === 'fix' ? 'PENDING' : existing.fixStatus;

    const updated = await tx.aIInsight.update({
      where: { findingId },
      data: {
        generationStatus: computeAggregateStatus(nextExplanationStatus, nextFixStatus),
        explanationStatus: nextExplanationStatus,
        fixStatus: nextFixStatus,
        promptVersion,
        ...(kind === 'explanation'
          ? { explanationErrorCode: null, explanationErrorMessage: null }
          : { fixErrorCode: null, fixErrorMessage: null }),
      },
    });

    return { state: 'claimed', insight: updated };
  });
}

export async function markAIInsightGenerating(
  findingId: string,
  kind: 'explanation' | 'fix',
): Promise<AIInsight> {
  return prisma.$transaction(async (tx) => {
    const existing = await tx.aIInsight.findUnique({ where: { findingId } });
    const nextExplanationStatus: AIInsightGenerationStatus =
      kind === 'explanation' ? 'GENERATING' : (existing?.explanationStatus ?? 'NOT_GENERATED');
    const nextFixStatus: AIInsightGenerationStatus =
      kind === 'fix' ? 'GENERATING' : (existing?.fixStatus ?? 'NOT_GENERATED');

    return tx.aIInsight.upsert({
      where: { findingId },
      create: {
        findingId,
        generationStatus: 'GENERATING',
        explanationStatus: nextExplanationStatus,
        fixStatus: nextFixStatus,
      },
      update: {
        generationStatus: computeAggregateStatus(nextExplanationStatus, nextFixStatus),
        explanationStatus: nextExplanationStatus,
        fixStatus: nextFixStatus,
      },
    });
  });
}

export async function saveAIExplanation(
  findingId: string,
  data: AIExplanationOutput,
  meta: {
    provider: string;
    model: string;
    promptVersion: string;
    sourceContextAvailable: boolean;
    secretsRedactedCount: number;
  },
): Promise<AIInsight> {
  return prisma.$transaction(async (tx) => {
    const existing = await tx.aIInsight.findUnique({ where: { findingId } });
    const fixStatus = existing?.fixStatus ?? 'NOT_GENERATED';
    const nextAggregate = computeAggregateStatus('COMPLETED', fixStatus);

    return tx.aIInsight.upsert({
      where: { findingId },
      create: {
        findingId,
        explanation: data.explanation,
        contextAnalysis: data.contextAnalysis,
        attackScenario: data.attackScenario,
        impact: data.impact,
        recommendation: data.recommendation,
        explanationStatus: 'COMPLETED',
        fixStatus,
        generationStatus: nextAggregate,
        provider: meta.provider,
        model: meta.model,
        promptVersion: meta.promptVersion,
        explanationGeneratedAt: new Date(),
        sourceContextAvailable: meta.sourceContextAvailable,
        secretsRedactedCount: meta.secretsRedactedCount,
      },
      update: {
        explanation: data.explanation,
        contextAnalysis: data.contextAnalysis,
        attackScenario: data.attackScenario,
        impact: data.impact,
        recommendation: data.recommendation,
        explanationStatus: 'COMPLETED',
        generationStatus: nextAggregate,
        provider: meta.provider,
        model: meta.model,
        promptVersion: meta.promptVersion,
        explanationGeneratedAt: new Date(),
        explanationErrorCode: null,
        explanationErrorMessage: null,
        sourceContextAvailable: meta.sourceContextAvailable,
        secretsRedactedCount: Math.max(
          existing?.secretsRedactedCount ?? 0,
          meta.secretsRedactedCount,
        ),
      },
    });
  });
}

export async function saveAIFix(
  findingId: string,
  data: AIFixOutput,
  meta: {
    provider: string;
    model: string;
    promptVersion: string;
    sourceContextAvailable: boolean;
    secretsRedactedCount: number;
  },
): Promise<AIInsight> {
  return prisma.$transaction(async (tx) => {
    const existing = await tx.aIInsight.findUnique({ where: { findingId } });
    const explanationStatus = existing?.explanationStatus ?? 'NOT_GENERATED';
    const nextAggregate = computeAggregateStatus(explanationStatus, 'COMPLETED');

    return tx.aIInsight.upsert({
      where: { findingId },
      create: {
        findingId,
        fixedCode: data.fixedCode,
        fixRationale: data.fixRationale,
        changes: data.changes as unknown as Prisma.InputJsonValue,
        additionalNotes: data.additionalNotes,
        explanationStatus,
        fixStatus: 'COMPLETED',
        generationStatus: nextAggregate,
        provider: meta.provider,
        model: meta.model,
        promptVersion: meta.promptVersion,
        fixGeneratedAt: new Date(),
        sourceContextAvailable: meta.sourceContextAvailable,
        secretsRedactedCount: meta.secretsRedactedCount,
      },
      update: {
        fixedCode: data.fixedCode,
        fixRationale: data.fixRationale,
        changes: data.changes as unknown as Prisma.InputJsonValue,
        additionalNotes: data.additionalNotes,
        fixStatus: 'COMPLETED',
        generationStatus: nextAggregate,
        provider: meta.provider,
        model: meta.model,
        promptVersion: meta.promptVersion,
        fixGeneratedAt: new Date(),
        fixErrorCode: null,
        fixErrorMessage: null,
        sourceContextAvailable: meta.sourceContextAvailable,
        secretsRedactedCount: Math.max(
          existing?.secretsRedactedCount ?? 0,
          meta.secretsRedactedCount,
        ),
      },
    });
  });
}

export async function markAIInsightFailed(
  findingId: string,
  kind: 'explanation' | 'fix',
  errorCode: string,
  errorMessage: string,
): Promise<AIInsight> {
  return prisma.$transaction(async (tx) => {
    const existing = await tx.aIInsight.findUnique({ where: { findingId } });
    const nextExplanationStatus: AIInsightGenerationStatus =
      kind === 'explanation' ? 'FAILED' : (existing?.explanationStatus ?? 'NOT_GENERATED');
    const nextFixStatus: AIInsightGenerationStatus =
      kind === 'fix' ? 'FAILED' : (existing?.fixStatus ?? 'NOT_GENERATED');
    const safeMessage = errorMessage.slice(0, 1000);

    return tx.aIInsight.upsert({
      where: { findingId },
      create: {
        findingId,
        generationStatus: 'FAILED',
        explanationStatus: nextExplanationStatus,
        fixStatus: nextFixStatus,
        ...(kind === 'explanation'
          ? { explanationErrorCode: errorCode, explanationErrorMessage: safeMessage }
          : { fixErrorCode: errorCode, fixErrorMessage: safeMessage }),
      },
      update: {
        generationStatus: computeAggregateStatus(nextExplanationStatus, nextFixStatus),
        explanationStatus: nextExplanationStatus,
        fixStatus: nextFixStatus,
        ...(kind === 'explanation'
          ? { explanationErrorCode: errorCode, explanationErrorMessage: safeMessage }
          : { fixErrorCode: errorCode, fixErrorMessage: safeMessage }),
      },
    });
  });
}
