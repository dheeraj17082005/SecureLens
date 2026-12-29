import { GoogleGenAI } from '@google/genai';
import { env } from '../../config';
import {
  AIProviderError,
  type AIGenerationRequest,
  type AIGenerationResult,
  type AIProvider,
} from '../types/ai.types';

export interface GeminiProviderConfig {
  apiKey?: string;
  model: string;
  timeoutMs: number;
  maxOutputTokens: number;
}

/**
 * Classifies Gemini SDK / HTTP errors into safe, actionable error categories
 * without exposing API keys, headers, or sensitive request payloads.
 */
export function classifyGeminiError(err: unknown): AIProviderError {
  if (err instanceof AIProviderError) {
    return err;
  }

  const rawMessage = err instanceof Error ? err.message : String(err);
  const lower = rawMessage.toLowerCase();
  const status =
    typeof err === 'object' && err !== null && 'status' in err
      ? Number((err as { status?: unknown }).status)
      : undefined;

  if (
    lower.includes('timeout') ||
    lower.includes('aborted') ||
    lower.includes('deadline exceeded')
  ) {
    return new AIProviderError(
      'AI_PROVIDER_TIMEOUT',
      'AI provider request timed out. Please try again.',
      true,
    );
  }

  if (
    status === 401 ||
    status === 403 ||
    lower.includes('api key not valid') ||
    lower.includes('invalid api key') ||
    lower.includes('permission_denied')
  ) {
    return new AIProviderError(
      'AI_INVALID_API_KEY',
      'AI provider rejected the configured API credentials.',
      false,
    );
  }

  if (
    lower.includes('quota') ||
    lower.includes('billing') ||
    (lower.includes('resource_exhausted') && lower.includes('day'))
  ) {
    return new AIProviderError(
      'AI_QUOTA_EXHAUSTED',
      'AI provider quota has been exhausted. Check your Gemini billing or quota limits.',
      false,
    );
  }

  if (status === 429 || lower.includes('rate limit') || lower.includes('too many requests')) {
    return new AIProviderError(
      'AI_RATE_LIMITED',
      'AI provider rate limit reached. The job will retry shortly.',
      true,
    );
  }

  if (
    status === 502 ||
    status === 503 ||
    status === 504 ||
    lower.includes('unavailable') ||
    lower.includes('overloaded')
  ) {
    return new AIProviderError(
      'AI_PROVIDER_UNAVAILABLE',
      'AI provider is temporarily unavailable. Please try again later.',
      true,
    );
  }

  if (
    lower.includes('fetch failed') ||
    lower.includes('econnreset') ||
    lower.includes('enotfound') ||
    lower.includes('etimedout') ||
    lower.includes('network')
  ) {
    return new AIProviderError(
      'AI_NETWORK_ERROR',
      'Network error occurred while contacting the AI provider.',
      true,
    );
  }

  return new AIProviderError(
    'AI_UNKNOWN_ERROR',
    'AI provider failed to generate a response.',
    false,
  );
}

/**
 * Official Google Gemini API provider powered by @google/genai.
 */
export class GeminiProvider implements AIProvider {
  public readonly name = 'gemini';
  public readonly model: string;
  private readonly apiKey?: string;
  private readonly timeoutMs: number;
  private readonly maxOutputTokens: number;
  private client?: GoogleGenAI;

  constructor(config?: Partial<GeminiProviderConfig>) {
    this.apiKey = config?.apiKey ?? env.GEMINI_API_KEY;
    this.model = config?.model ?? env.GEMINI_MODEL;
    this.timeoutMs = config?.timeoutMs ?? env.GEMINI_TIMEOUT_MS;
    this.maxOutputTokens = config?.maxOutputTokens ?? env.GEMINI_MAX_OUTPUT_TOKENS;
  }

  isAvailable(): boolean {
    return typeof this.apiKey === 'string' && this.apiKey.trim().length > 0;
  }

  private getClient(): GoogleGenAI {
    if (!this.isAvailable() || !this.apiKey) {
      throw new AIProviderError(
        'AI_NOT_CONFIGURED',
        'Gemini AI is not configured. Set GEMINI_API_KEY on the server to enable AI insights.',
        false,
      );
    }

    if (!this.client) {
      this.client = new GoogleGenAI({ apiKey: this.apiKey });
    }
    return this.client;
  }

  async generateStructuredJson(request: AIGenerationRequest): Promise<AIGenerationResult> {
    const client = this.getClient();
    const timeoutMs = request.timeoutMs ?? this.timeoutMs;
    const timeoutController = new AbortController();

    const onExternalAbort = () => timeoutController.abort();
    request.signal?.addEventListener('abort', onExternalAbort, { once: true });

    let timeoutHandle: NodeJS.Timeout | undefined;
    try {
      const timeoutPromise = new Promise<never>((_resolve, reject) => {
        timeoutHandle = setTimeout(() => {
          timeoutController.abort();
          reject(
            new AIProviderError(
              'AI_PROVIDER_TIMEOUT',
              `Gemini request timed out after ${timeoutMs}ms.`,
              true,
            ),
          );
        }, timeoutMs);
        timeoutHandle.unref();
      });

      const responsePromise = client.models.generateContent({
        model: this.model,
        contents: request.userPrompt,
        config: {
          systemInstruction: request.systemInstruction,
          responseMimeType: 'application/json',
          responseJsonSchema: request.responseJsonSchema,
          temperature: 0.2,
          maxOutputTokens: request.maxOutputTokens ?? this.maxOutputTokens,
          abortSignal: timeoutController.signal,
        },
      });

      const response = await Promise.race([responsePromise, timeoutPromise]);
      const rawText = typeof response.text === 'string' ? response.text : '';

      if (!rawText.trim()) {
        throw new AIProviderError(
          'AI_MALFORMED_OUTPUT',
          'Gemini returned an empty response body.',
          false,
        );
      }

      return {
        rawText,
        provider: this.name,
        model: this.model,
      };
    } catch (err) {
      throw classifyGeminiError(err);
    } finally {
      if (timeoutHandle) {
        clearTimeout(timeoutHandle);
      }
      request.signal?.removeEventListener('abort', onExternalAbort);
    }
  }
}
