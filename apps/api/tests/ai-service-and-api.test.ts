import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  findFindingWithScanById: vi.fn(),
  findAIInsightByFindingId: vi.fn(),
  claimAIInsightSlot: vi.fn(),
  markAIInsightGenerating: vi.fn(),
  saveAIExplanation: vi.fn(),
  saveAIFix: vi.fn(),
  markAIInsightFailed: vi.fn(),
  enqueueAIJob: vi.fn(),
}));

vi.mock('../src/repositories/ai-insight.repository', () => ({
  findFindingWithScanById: mocks.findFindingWithScanById,
  findAIInsightByFindingId: mocks.findAIInsightByFindingId,
  claimAIInsightSlot: mocks.claimAIInsightSlot,
  markAIInsightGenerating: mocks.markAIInsightGenerating,
  saveAIExplanation: mocks.saveAIExplanation,
  saveAIFix: mocks.saveAIFix,
  markAIInsightFailed: mocks.markAIInsightFailed,
}));

vi.mock('../src/queues/ai.queue', async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return {
    ...actual,
    enqueueAIJob: mocks.enqueueAIJob,
  };
});

import { GeminiProvider } from '../src/ai/providers/gemini.provider';
import { processAIGenerationJob, requestAIGeneration } from '../src/ai/services/ai.service';
import { AI_PROMPT_VERSION, AIProviderError, type AIProvider } from '../src/ai/types/ai.types';
import { createApp } from '../src/app';

const USER_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const FINDING_ID = '33333333-3333-4333-8333-333333333333';
const SCAN_ID = '22222222-2222-4222-8222-222222222222';
const AUTH_COOKIE = 'securelens_session=test-valid-session-token-123456';
const TEST_CSRF = 'test-csrf-token-value';

vi.mock('../src/services/auth.service', async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return {
    ...actual,
    resolveActiveSession: vi.fn(async (token: string) => {
      if (token !== 'test-valid-session-token-123456') return null;
      return {
        user: {
          id: USER_ID,
          name: 'Test User',
          email: 'test@example.com',
          createdAt: new Date().toISOString(),
        },
        tokenHash: 'test-token-hash',
        csrfToken: TEST_CSRF,
      };
    }),
  };
});

function makeFindingRecord() {
  return {
    id: FINDING_ID,
    scanId: SCAN_ID,
    ruleId: 'javascript.lang.security.detect-eval',
    title: 'Eval Injection',
    severity: 'ERROR' as const,
    filePath: 'app.js',
    lineNumber: 3,
    endLine: 3,
    column: 1,
    endColumn: 12,
    description: 'Avoid eval() on untrusted input.',
    codeSnippet: null,
    cwe: ['CWE-95'],
    owasp: ['A03:2021 - Injection'],
    confidence: 'HIGH',
    metadata: { category: 'security' },
    status: 'OPEN' as const,
    createdAt: new Date(),
    updatedAt: new Date(),
    scan: {
      id: SCAN_ID,
      projectId: '11111111-1111-4111-8111-111111111111',
      status: 'COMPLETED' as const,
      totalFindings: 1,
      archiveKey: null,
      archiveSize: null,
      startedAt: new Date(),
      completedAt: new Date(),
      errorMessage: null,
      createdAt: new Date(),
    },
  };
}

describe('AI Service, Caching, Queueing & API Endpoints', () => {
  const app = createApp();
  let tmpDir: string;

  beforeEach(async () => {
    vi.clearAllMocks();
    tmpDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'securelens-ai-svc-'));
  });

  afterEach(async () => {
    await fsp.rm(tmpDir, { recursive: true, force: true });
  });

  it('redacts secrets before calling provider mock and does not modify source files', async () => {
    const sourceFile = path.join(tmpDir, 'app.js');
    const originalSource = [
      'const apiKey = "sk-live-secret-never-send-to-gemini-123456";',
      'const token = "my-secret-bearer-token-99999";',
      'eval(req.query.expr);',
    ].join('\n');
    await fsp.writeFile(sourceFile, originalSource);

    mocks.findFindingWithScanById.mockResolvedValue(makeFindingRecord());
    mocks.findAIInsightByFindingId.mockResolvedValue(null);
    mocks.markAIInsightGenerating.mockResolvedValue({});
    mocks.saveAIFix.mockResolvedValue({ findingId: FINDING_ID, fixStatus: 'COMPLETED' });

    const generateStructuredJson = vi.fn().mockResolvedValue({
      rawText: JSON.stringify({
        fixedCode: 'const result = safeEvaluate(req.query.expr);',
        fixRationale: 'Replaces eval with a constrained safe evaluator.',
        changes: [
          {
            before: 'eval(req.query.expr);',
            after: 'const result = safeEvaluate(req.query.expr);',
          },
        ],
        additionalNotes: 'Use a vetted expression parser library.',
      }),
      provider: 'mock-gemini',
      model: 'gemini-3.8-flash',
    });

    const mockProvider: AIProvider = {
      name: 'mock-gemini',
      model: 'gemini-3.8-flash',
      isAvailable: () => true,
      generateStructuredJson,
    };

    await processAIGenerationJob(FINDING_ID, 'fix', {
      provider: mockProvider,
      extractRootDir: tmpDir,
    });

    expect(generateStructuredJson).toHaveBeenCalledTimes(1);
    const sentPrompt = generateStructuredJson.mock.calls[0]?.[0]?.userPrompt as string;
    expect(sentPrompt).not.toContain('sk-live-secret-never-send-to-gemini-123456');
    expect(sentPrompt).not.toContain('my-secret-bearer-token-99999');
    expect(sentPrompt).toContain('[REDACTED_SECRET]');

    // Uploaded source file must remain completely untouched.
    const afterSource = await fsp.readFile(sourceFile, 'utf8');
    expect(afterSource).toBe(originalSource);
  });

  it('returns cached explanation without calling enqueue or provider', async () => {
    mocks.findFindingWithScanById.mockResolvedValue(makeFindingRecord());
    mocks.findAIInsightByFindingId.mockResolvedValue({
      findingId: FINDING_ID,
      explanationStatus: 'COMPLETED',
      fixStatus: 'NOT_GENERATED',
      explanation: 'Cached explanation text.',
      promptVersion: AI_PROMPT_VERSION,
    });

    const enqueue = vi.fn();
    const mockProvider: AIProvider = {
      name: 'gemini',
      model: 'gemini-3.8-flash',
      isAvailable: () => false, // Even if key is later removed, cached results are returned.
      generateStructuredJson: vi.fn(),
    };

    const result = await requestAIGeneration(FINDING_ID, 'explanation', {
      provider: mockProvider,
      enqueue,
    });

    expect(result.statusCode).toBe(200);
    expect(result.payload).toMatchObject({
      cached: true,
      status: 'COMPLETED',
      kind: 'explanation',
    });
    expect(enqueue).not.toHaveBeenCalled();
  });

  it('enqueues fix generation even when explanation is already completed', async () => {
    mocks.findFindingWithScanById.mockResolvedValue(makeFindingRecord());
    mocks.findAIInsightByFindingId.mockResolvedValue({
      findingId: FINDING_ID,
      explanationStatus: 'COMPLETED',
      fixStatus: 'NOT_GENERATED',
      explanation: 'Cached explanation text.',
      fixedCode: null,
      promptVersion: AI_PROMPT_VERSION,
    });
    mocks.claimAIInsightSlot.mockResolvedValue({
      state: 'claimed',
      insight: { explanationStatus: 'COMPLETED', fixStatus: 'PENDING' },
    });

    const enqueue = vi.fn().mockResolvedValue(`ai-fix-${FINDING_ID}`);
    const mockProvider: AIProvider = {
      name: 'gemini',
      model: 'gemini-3.8-flash',
      isAvailable: () => true,
      generateStructuredJson: vi.fn(),
    };

    const result = await requestAIGeneration(FINDING_ID, 'fix', {
      provider: mockProvider,
      enqueue,
    });

    expect(result.statusCode).toBe(202);
    expect(result.payload).toMatchObject({
      cached: false,
      status: 'PENDING',
      kind: 'fix',
      jobId: `ai-fix-${FINDING_ID}`,
    });
    expect(enqueue).toHaveBeenCalledWith('fix', FINDING_ID);
  });

  it('prevents duplicate jobs when generation is already in progress', async () => {
    mocks.findFindingWithScanById.mockResolvedValue(makeFindingRecord());
    mocks.findAIInsightByFindingId.mockResolvedValue(null);
    mocks.claimAIInsightSlot.mockResolvedValue({
      state: 'in_progress',
      insight: { explanationStatus: 'GENERATING' },
    });

    const enqueue = vi.fn();
    const result = await requestAIGeneration(FINDING_ID, 'explanation', {
      provider: {
        name: 'gemini',
        model: 'gemini-3.8-flash',
        isAvailable: () => true,
        generateStructuredJson: vi.fn(),
      },
      enqueue,
    });

    expect(result.statusCode).toBe(202);
    expect(result.payload).toMatchObject({ cached: false, status: 'GENERATING' });
    expect(enqueue).not.toHaveBeenCalled();
  });

  it('fails AI gracefully without affecting scan status when provider times out or errors', async () => {
    const finding = makeFindingRecord();
    mocks.findFindingWithScanById.mockResolvedValue(finding);
    mocks.findAIInsightByFindingId.mockResolvedValue(null);
    mocks.markAIInsightGenerating.mockResolvedValue({});
    mocks.markAIInsightFailed.mockResolvedValue({ explanationStatus: 'FAILED' });

    const failingProvider: AIProvider = {
      name: 'gemini',
      model: 'gemini-3.8-flash',
      isAvailable: () => true,
      generateStructuredJson: vi
        .fn()
        .mockRejectedValue(new AIProviderError('AI_PROVIDER_TIMEOUT', 'Timed out', true)),
    };

    await expect(
      processAIGenerationJob(FINDING_ID, 'explanation', {
        provider: failingProvider,
        extractRootDir: tmpDir,
      }),
    ).rejects.toMatchObject({ code: 'AI_PROVIDER_TIMEOUT', retryable: true });

    expect(mocks.markAIInsightFailed).toHaveBeenCalledWith(
      FINDING_ID,
      'explanation',
      'AI_PROVIDER_TIMEOUT',
      'Timed out',
    );
    // Semgrep scan status remains COMPLETED.
    expect(finding.scan.status).toBe('COMPLETED');
  });

  it('sanitizes unexpected non-AIProviderError messages before persisting (MEDIUM-2)', async () => {
    mocks.findFindingWithScanById.mockResolvedValue(makeFindingRecord());
    mocks.findAIInsightByFindingId.mockResolvedValue(null);
    mocks.markAIInsightGenerating.mockResolvedValue({});
    mocks.markAIInsightFailed.mockResolvedValue({ explanationStatus: 'FAILED' });

    const crashingProvider: AIProvider = {
      name: 'gemini',
      model: 'gemini-3.8-flash',
      isAvailable: () => true,
      generateStructuredJson: vi
        .fn()
        .mockRejectedValue(new Error('ENOENT /srv/private/storage/secret.js')),
    };

    await expect(
      processAIGenerationJob(FINDING_ID, 'explanation', {
        provider: crashingProvider,
        extractRootDir: tmpDir,
      }),
    ).rejects.toMatchObject({ code: 'AI_UNKNOWN_ERROR', retryable: false });

    const persistedMsg = mocks.markAIInsightFailed.mock.calls[0]?.[3] as string;
    expect(persistedMsg).toBe('Unexpected AI generation failure. Please try again later.');
    expect(persistedMsg).not.toContain('/srv/private');
  });

  it('sanitizes queue error message when AI enqueue fails (MEDIUM-2)', async () => {
    mocks.findFindingWithScanById.mockResolvedValue(makeFindingRecord());
    mocks.findAIInsightByFindingId.mockResolvedValue(null);
    mocks.claimAIInsightSlot.mockResolvedValue({
      state: 'claimed',
      insight: { explanationStatus: 'PENDING', fixStatus: 'NOT_GENERATED' },
    });
    mocks.markAIInsightFailed.mockResolvedValue({ explanationStatus: 'FAILED' });

    await expect(
      requestAIGeneration(FINDING_ID, 'explanation', {
        provider: {
          name: 'gemini',
          model: 'gemini-3.8-flash',
          isAvailable: () => true,
          generateStructuredJson: vi.fn(),
        },
        enqueue: vi
          .fn()
          .mockRejectedValue(new Error('ECONNREFUSED redis://private-cache.internal:6379')),
      }),
    ).rejects.toThrow();

    const persistedMsg = mocks.markAIInsightFailed.mock.calls[0]?.[3] as string;
    expect(persistedMsg).toBe('AI generation queue is temporarily unavailable. Please try again.');
    expect(persistedMsg).not.toContain('private-cache.internal');
  });

  it('GET /api/findings/:id/ai returns NOT_GENERATED state and aiAvailable=false without key', async () => {
    const spy = vi.spyOn(GeminiProvider.prototype, 'isAvailable').mockReturnValue(false);
    try {
      mocks.findFindingWithScanById.mockResolvedValue(makeFindingRecord());
      mocks.findAIInsightByFindingId.mockResolvedValue(null);

      const res = await request(app)
        .get(`/api/findings/${FINDING_ID}/ai`)
        .set('Cookie', AUTH_COOKIE);
      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data).toMatchObject({
        findingId: FINDING_ID,
        aiAvailable: false,
        generationStatus: 'NOT_GENERATED',
        explanationStatus: 'NOT_GENERATED',
        fixStatus: 'NOT_GENERATED',
      });
    } finally {
      spy.mockRestore();
    }
  });

  it('POST /api/findings/:id/ai/explain and /fix return 503 when GEMINI_API_KEY is missing', async () => {
    const spy = vi.spyOn(GeminiProvider.prototype, 'isAvailable').mockReturnValue(false);
    try {
      mocks.findFindingWithScanById.mockResolvedValue(makeFindingRecord());
      mocks.findAIInsightByFindingId.mockResolvedValue(null);

      const explainRes = await request(app)
        .post(`/api/findings/${FINDING_ID}/ai/explain`)
        .set('Cookie', AUTH_COOKIE)
        .set('X-CSRF-Token', TEST_CSRF);
      expect(explainRes.status).toBe(503);
      expect(explainRes.body.error.code).toBe('SERVICE_UNAVAILABLE');

      const fixRes = await request(app)
        .post(`/api/findings/${FINDING_ID}/ai/fix`)
        .set('Cookie', AUTH_COOKIE)
        .set('X-CSRF-Token', TEST_CSRF);
      expect(fixRes.status).toBe(503);
    } finally {
      spy.mockRestore();
    }
  });

  it('POST /api/findings/:id/ai/explain returns 200 with cached explanation when present', async () => {
    mocks.findFindingWithScanById.mockResolvedValue(makeFindingRecord());
    mocks.findAIInsightByFindingId.mockResolvedValue({
      findingId: FINDING_ID,
      explanationStatus: 'COMPLETED',
      fixStatus: 'NOT_GENERATED',
      explanation: 'Cached explanation.',
      promptVersion: AI_PROMPT_VERSION,
    });

    const res = await request(app)
      .post(`/api/findings/${FINDING_ID}/ai/explain`)
      .set('Cookie', AUTH_COOKIE)
      .set('X-CSRF-Token', TEST_CSRF);
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ cached: true, status: 'COMPLETED' });
  });

  // Optional live Gemini smoke test — only runs when real GEMINI_API_KEY is provided.
  const hasRealGeminiKey = Boolean(process.env.GEMINI_API_KEY?.trim());
  it.skipIf(!hasRealGeminiKey)(
    'optional live Gemini API smoke test returns valid structured JSON',
    async () => {
      const provider = new GeminiProvider();
      const result = await provider.generateStructuredJson({
        systemInstruction: 'Return JSON only.',
        userPrompt: 'Explain why eval(userInput) in JavaScript is dangerous.',
        responseJsonSchema: {
          type: 'object',
          properties: {
            explanation: { type: 'string' },
            contextAnalysis: { type: 'string' },
            attackScenario: { type: 'string' },
            impact: { type: 'string' },
            recommendation: { type: 'string' },
          },
          required: [
            'explanation',
            'contextAnalysis',
            'attackScenario',
            'impact',
            'recommendation',
          ],
        },
      });
      expect(result.rawText.length).toBeGreaterThan(20);
    },
  );
});
