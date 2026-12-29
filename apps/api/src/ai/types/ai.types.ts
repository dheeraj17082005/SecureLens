import type { FindingSeverity } from '@securelens/shared';

export const AI_PROMPT_VERSION = 'v1';

export type AIErrorCode =
  | 'AI_NOT_CONFIGURED'
  | 'AI_INVALID_API_KEY'
  | 'AI_RATE_LIMITED'
  | 'AI_QUOTA_EXHAUSTED'
  | 'AI_PROVIDER_TIMEOUT'
  | 'AI_PROVIDER_UNAVAILABLE'
  | 'AI_NETWORK_ERROR'
  | 'AI_MALFORMED_OUTPUT'
  | 'AI_INVALID_SCHEMA'
  | 'AI_UNKNOWN_ERROR';

export class AIProviderError extends Error {
  public readonly code: AIErrorCode;
  public readonly retryable: boolean;

  constructor(code: AIErrorCode, message: string, retryable: boolean) {
    super(message);
    this.name = 'AIProviderError';
    this.code = code;
    this.retryable = retryable;
  }
}

export interface AIExplanationOutput {
  explanation: string;
  contextAnalysis: string;
  attackScenario: string;
  impact: string;
  recommendation: string;
}

export interface AICodeChange {
  before: string;
  after: string;
}

export interface AIFixOutput {
  fixedCode: string;
  fixRationale: string;
  changes: AICodeChange[];
  additionalNotes: string;
}

export interface FindingContextInput {
  findingId: string;
  scanId: string;
  ruleId: string;
  title: string;
  severity: FindingSeverity;
  filePath: string;
  lineNumber: number;
  endLine: number | null;
  description: string;
  codeSnippet: string | null;
  cwe: string[];
  owasp: string[];
  confidence: string | null;
  metadata: Record<string, unknown> | null;
}

export interface ExtractedSourceContext {
  finding: FindingContextInput;
  sourceAvailable: boolean;
  sourceReason?: string;
  language: string;
  flaggedSnippet: string | null;
  surroundingSnippet: string | null;
  contextStartLine: number | null;
  contextEndLine: number | null;
  secretsRedactedCount: number;
  truncated: boolean;
}

export interface AIGenerationRequest {
  systemInstruction: string;
  userPrompt: string;
  responseJsonSchema: Record<string, unknown>;
  maxOutputTokens?: number;
  timeoutMs?: number;
  signal?: AbortSignal;
}

export interface AIGenerationResult {
  rawText: string;
  provider: string;
  model: string;
}

/**
 * Provider abstraction allowing Gemini today and OpenRouter or other providers later
 * without changing orchestration, caching, prompt construction, or persistence logic.
 */
export interface AIProvider {
  readonly name: string;
  readonly model: string;
  isAvailable(): boolean;
  generateStructuredJson(request: AIGenerationRequest): Promise<AIGenerationResult>;
}
