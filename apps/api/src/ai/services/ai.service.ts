import path from 'node:path';
import type { AIInsight } from '@prisma/client';
import type { AICodeChangeDTO, AIInsightDTO, AIJobAcceptedDTO } from '@securelens/shared';
import { env } from '../../config';
import { enqueueAIJob } from '../../queues/ai.queue';
import {
  claimAIInsightSlot,
  findAIInsightByFindingId,
  findFindingWithScanById,
  markAIInsightFailed,
  markAIInsightGenerating,
  saveAIExplanation,
  saveAIFix,
  type FindingWithScan,
} from '../../repositories/ai-insight.repository';
import { resolveArchivePath } from '../../services/scan.service';
import { NotFoundError, ServiceUnavailableError } from '../../utils';
import { buildVulnerabilityExplanationPrompt, buildVulnerabilityFixPrompt } from '../prompts';
import { GeminiProvider } from '../providers';
import {
  AI_PROMPT_VERSION,
  AIProviderError,
  type AIProvider,
  type FindingContextInput,
} from '../types';
import {
  AI_EXPLANATION_JSON_SCHEMA,
  AI_FIX_JSON_SCHEMA,
  aiExplanationSchema,
  aiFixSchema,
  parseAndValidateAIJson,
} from '../validators';
import { extractFindingSourceContext } from './ai-context.service';

export type AIJobKind = 'explanation' | 'fix';

let defaultProvider: AIProvider | undefined;

export function getDefaultAIProvider(): AIProvider {
  if (!defaultProvider) {
    defaultProvider = new GeminiProvider();
  }
  return defaultProvider;
}

function toFindingContextInput(record: FindingWithScan): FindingContextInput {
  return {
    findingId: record.id,
    scanId: record.scanId,
    ruleId: record.ruleId,
    title: record.title,
    severity: record.severity,
    filePath: record.filePath,
    lineNumber: record.lineNumber,
    endLine: record.endLine,
    description: record.description,
    codeSnippet: record.codeSnippet,
    cwe: record.cwe,
    owasp: record.owasp,
    confidence: record.confidence,
    metadata:
      record.metadata && typeof record.metadata === 'object' && !Array.isArray(record.metadata)
        ? (record.metadata as Record<string, unknown>)
        : null,
  };
}

export function mapAIInsightToDTO(
  findingId: string,
  insight: AIInsight | null,
  aiAvailable: boolean,
): AIInsightDTO {
  if (!insight) {
    return {
      findingId,
      aiAvailable,
      generationStatus: 'NOT_GENERATED',
      explanationStatus: 'NOT_GENERATED',
      fixStatus: 'NOT_GENERATED',
      explanation: null,
      contextAnalysis: null,
      attackScenario: null,
      impact: null,
      recommendation: null,
      fixedCode: null,
      fixRationale: null,
      changes: null,
      additionalNotes: null,
      provider: null,
      model: null,
      promptVersion: null,
      sourceContextAvailable: null,
      secretsRedactedCount: 0,
      explanationGeneratedAt: null,
      fixGeneratedAt: null,
      explanationErrorCode: null,
      explanationErrorMessage: null,
      fixErrorCode: null,
      fixErrorMessage: null,
      updatedAt: null,
    };
  }

  return {
    findingId: insight.findingId,
    aiAvailable,
    generationStatus: insight.generationStatus,
    explanationStatus: insight.explanationStatus,
    fixStatus: insight.fixStatus,
    explanation: insight.explanation,
    contextAnalysis: insight.contextAnalysis,
    attackScenario: insight.attackScenario,
    impact: insight.impact,
    recommendation: insight.recommendation,
    fixedCode: insight.fixedCode,
    fixRationale: insight.fixRationale,
    changes: Array.isArray(insight.changes)
      ? (insight.changes as unknown as AICodeChangeDTO[])
      : null,
    additionalNotes: insight.additionalNotes,
    provider: insight.provider,
    model: insight.model,
    promptVersion: insight.promptVersion,
    sourceContextAvailable: insight.sourceContextAvailable,
    secretsRedactedCount: insight.secretsRedactedCount,
    explanationGeneratedAt: insight.explanationGeneratedAt
      ? insight.explanationGeneratedAt.toISOString()
      : null,
    fixGeneratedAt: insight.fixGeneratedAt ? insight.fixGeneratedAt.toISOString() : null,
    explanationErrorCode: insight.explanationErrorCode,
    explanationErrorMessage: insight.explanationErrorMessage,
    fixErrorCode: insight.fixErrorCode,
    fixErrorMessage: insight.fixErrorMessage,
    updatedAt: insight.updatedAt.toISOString(),
  };
}

export async function getAIInsightForFinding(
  findingId: string,
  provider: AIProvider = getDefaultAIProvider(),
  userId?: string,
): Promise<AIInsightDTO> {
  const finding = await findFindingWithScanById(findingId, userId);
  if (!finding) {
    throw new NotFoundError(`Finding not found: ${findingId}`);
  }
  const insight = await findAIInsightByFindingId(findingId);
  return mapAIInsightToDTO(findingId, insight, provider.isAvailable());
}

/**
 * Checks cache, prevents duplicate concurrent requests, validates AI provider availability,
 * and enqueues an asynchronous explanation or fix job.
 * Never blocks on Gemini generation.
 */
export async function requestAIGeneration(
  findingId: string,
  kind: AIJobKind,
  deps?: {
    userId?: string;
    provider?: AIProvider;
    enqueue?: (kind: AIJobKind, findingId: string) => Promise<string>;
  },
): Promise<{ statusCode: 200 | 202; payload: AIJobAcceptedDTO }> {
  const provider = deps?.provider ?? getDefaultAIProvider();
  const finding = await findFindingWithScanById(findingId, deps?.userId);
  if (!finding) {
    throw new NotFoundError(`Finding not found: ${findingId}`);
  }

  // If cached result already exists, return it immediately even if provider key is later removed.
  const existing = await findAIInsightByFindingId(findingId);
  if (existing) {
    const existingStatus = kind === 'explanation' ? existing.explanationStatus : existing.fixStatus;
    const hasContent =
      kind === 'explanation' ? Boolean(existing.explanation) : Boolean(existing.fixedCode);
    if (
      existingStatus === 'COMPLETED' &&
      hasContent &&
      existing.promptVersion === AI_PROMPT_VERSION
    ) {
      return {
        statusCode: 200,
        payload: {
          findingId,
          kind,
          status: 'COMPLETED',
          cached: true,
        },
      };
    }
  }

  if (!provider.isAvailable()) {
    throw new ServiceUnavailableError(
      'AI analysis is unavailable because GEMINI_API_KEY is not configured on the server.',
      { code: 'AI_NOT_CONFIGURED' },
    );
  }

  const claim = await claimAIInsightSlot(
    findingId,
    kind,
    env.AI_STALE_GENERATION_MS,
    AI_PROMPT_VERSION,
  );

  if (claim.state === 'cached') {
    return {
      statusCode: 200,
      payload: {
        findingId,
        kind,
        status: 'COMPLETED',
        cached: true,
      },
    };
  }

  if (claim.state === 'in_progress') {
    const currentStatus =
      kind === 'explanation' ? claim.insight.explanationStatus : claim.insight.fixStatus;
    return {
      statusCode: 202,
      payload: {
        findingId,
        kind,
        status: currentStatus,
        cached: false,
      },
    };
  }

  if (!deps?.enqueue && env.JOB_EXECUTION_MODE === 'inline') {
    // Free-tier mode (no Redis/separate worker): return 202 immediately and process in-process.
    setImmediate(() => {
      void processAIGenerationJob(findingId, kind).catch((err) => {
        console.error(`[SecureLens Inline AI] ${kind} failed for finding ${findingId}:`, err);
      });
    });

    return {
      statusCode: 202,
      payload: {
        findingId,
        kind,
        status: 'PENDING',
        cached: false,
        jobId: `inline-ai-${kind}-${findingId}`,
      },
    };
  }

  try {
    const jobId = deps?.enqueue
      ? await deps.enqueue(kind, findingId)
      : await enqueueAIJob(kind, { findingId });

    return {
      statusCode: 202,
      payload: {
        findingId,
        kind,
        status: 'PENDING',
        cached: false,
        jobId,
      },
    };
  } catch (err) {
    console.error(`[SecureLens AI] Failed to enqueue ${kind} job for finding ${findingId}:`, err);
    await markAIInsightFailed(
      findingId,
      kind,
      'AI_QUEUE_UNAVAILABLE',
      'AI generation queue is temporarily unavailable. Please try again.',
    ).catch(() => undefined);
    throw err;
  }
}

export interface ProcessAIGenerationOptions {
  provider?: AIProvider;
  extractRootDir?: string;
  archivePath?: string;
  signal?: AbortSignal;
}

/**
 * Worker-side processor for AI explanation and fix jobs.
 * Never throws in a way that alters the associated Semgrep scan status.
 */
export async function processAIGenerationJob(
  findingId: string,
  kind: AIJobKind,
  options?: ProcessAIGenerationOptions,
): Promise<AIInsight> {
  const provider = options?.provider ?? getDefaultAIProvider();
  const finding = await findFindingWithScanById(findingId);
  if (!finding) {
    throw new AIProviderError('AI_UNKNOWN_ERROR', `Finding not found: ${findingId}`, false);
  }

  // Respect existing cache if already generated while job waited in queue.
  const existing = await findAIInsightByFindingId(findingId);
  if (existing) {
    const status = kind === 'explanation' ? existing.explanationStatus : existing.fixStatus;
    const hasContent =
      kind === 'explanation' ? Boolean(existing.explanation) : Boolean(existing.fixedCode);
    if (status === 'COMPLETED' && hasContent && existing.promptVersion === AI_PROMPT_VERSION) {
      return existing;
    }
  }

  if (!provider.isAvailable()) {
    const error = new AIProviderError(
      'AI_NOT_CONFIGURED',
      'Gemini AI is not configured. Set GEMINI_API_KEY on the server.',
      false,
    );
    await markAIInsightFailed(findingId, kind, error.code, error.message);
    throw error;
  }

  await markAIInsightGenerating(findingId, kind);

  try {
    const extractRootDir =
      options?.extractRootDir ??
      path.join(path.resolve(env.STORAGE_DIR), 'scans', finding.scanId, 'source');
    const archivePath =
      options?.archivePath ??
      (finding.scan.archiveKey ? resolveArchivePath(finding.scan.archiveKey) : undefined);

    const context = await extractFindingSourceContext(toFindingContextInput(finding), {
      extractRootDir,
      archivePath,
      linesBefore: env.AI_CONTEXT_LINES_BEFORE,
      linesAfter: env.AI_CONTEXT_LINES_AFTER,
      maxContextChars: env.AI_MAX_CONTEXT_CHARS,
    });

    if (kind === 'explanation') {
      const prompt = buildVulnerabilityExplanationPrompt(context);
      const generation = await provider.generateStructuredJson({
        systemInstruction: prompt.systemInstruction,
        userPrompt: prompt.userPrompt,
        responseJsonSchema: AI_EXPLANATION_JSON_SCHEMA,
        signal: options?.signal,
      });

      const validated = parseAndValidateAIJson(generation.rawText, aiExplanationSchema);
      return await saveAIExplanation(findingId, validated, {
        provider: generation.provider,
        model: generation.model,
        promptVersion: AI_PROMPT_VERSION,
        sourceContextAvailable: context.sourceAvailable,
        secretsRedactedCount: context.secretsRedactedCount,
      });
    }

    const prompt = buildVulnerabilityFixPrompt(context);
    const generation = await provider.generateStructuredJson({
      systemInstruction: prompt.systemInstruction,
      userPrompt: prompt.userPrompt,
      responseJsonSchema: AI_FIX_JSON_SCHEMA,
      signal: options?.signal,
    });

    const validated = parseAndValidateAIJson(generation.rawText, aiFixSchema);
    return await saveAIFix(findingId, validated, {
      provider: generation.provider,
      model: generation.model,
      promptVersion: AI_PROMPT_VERSION,
      sourceContextAvailable: context.sourceAvailable,
      secretsRedactedCount: context.secretsRedactedCount,
    });
  } catch (err) {
    if (!(err instanceof AIProviderError)) {
      console.error(
        `[SecureLens AI] Unexpected ${kind} generation error for finding ${findingId}:`,
        err,
      );
    }
    const aiErr =
      err instanceof AIProviderError
        ? err
        : new AIProviderError(
            'AI_UNKNOWN_ERROR',
            'Unexpected AI generation failure. Please try again later.',
            false,
          );
    await markAIInsightFailed(findingId, kind, aiErr.code, aiErr.message);
    throw aiErr;
  }
}
