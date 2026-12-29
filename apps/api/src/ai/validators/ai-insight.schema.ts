import { z } from 'zod';
import { AIProviderError, type AIExplanationOutput, type AIFixOutput } from '../types/ai.types';

export const aiExplanationSchema: z.ZodType<AIExplanationOutput> = z
  .object({
    explanation: z.string().trim().min(10, 'explanation must be descriptive'),
    contextAnalysis: z.string().trim().min(10, 'contextAnalysis must be descriptive'),
    attackScenario: z.string().trim().min(10, 'attackScenario must be descriptive'),
    impact: z.string().trim().min(10, 'impact must be descriptive'),
    recommendation: z.string().trim().min(10, 'recommendation must be descriptive'),
  })
  .strict();

export const aiCodeChangeSchema = z
  .object({
    before: z.string().min(1, 'before snippet cannot be empty'),
    after: z.string().min(1, 'after snippet cannot be empty'),
  })
  .strict();

export const aiFixSchema: z.ZodType<AIFixOutput> = z
  .object({
    fixedCode: z.string().trim().min(1, 'fixedCode cannot be empty'),
    fixRationale: z.string().trim().min(10, 'fixRationale must be descriptive'),
    changes: z.array(aiCodeChangeSchema),
    additionalNotes: z.string().trim(),
  })
  .strict();

export const AI_EXPLANATION_JSON_SCHEMA: Record<string, unknown> = {
  type: 'object',
  properties: {
    explanation: {
      type: 'string',
      description: 'Plain-language explanation of the vulnerability for a junior developer.',
    },
    contextAnalysis: {
      type: 'string',
      description: 'Specific analysis of why the supplied code pattern is dangerous.',
    },
    attackScenario: {
      type: 'string',
      description: 'Short high-level exploitation scenario based on the supplied code.',
    },
    impact: {
      type: 'string',
      description: 'Realistic potential security consequences without exaggeration.',
    },
    recommendation: {
      type: 'string',
      description: 'Recommended secure development approach for this code.',
    },
  },
  required: ['explanation', 'contextAnalysis', 'attackScenario', 'impact', 'recommendation'],
  additionalProperties: false,
};

export const AI_FIX_JSON_SCHEMA: Record<string, unknown> = {
  type: 'object',
  properties: {
    fixedCode: {
      type: 'string',
      description: 'Complete corrected replacement snippet corresponding to the flagged region.',
    },
    fixRationale: {
      type: 'string',
      description: 'Why this correction resolves the vulnerability.',
    },
    changes: {
      type: 'array',
      description: 'Minimal before/after replacements.',
      items: {
        type: 'object',
        properties: {
          before: { type: 'string', description: 'Original vulnerable code.' },
          after: { type: 'string', description: 'Corrected secure code.' },
        },
        required: ['before', 'after'],
        additionalProperties: false,
      },
    },
    additionalNotes: {
      type: 'string',
      description: 'Any assumptions, required imports, or caveats if context is incomplete.',
    },
  },
  required: ['fixedCode', 'fixRationale', 'changes', 'additionalNotes'],
  additionalProperties: false,
};

/**
 * Strips optional markdown code fences (e.g. ```json ... ```) if a provider wraps JSON output.
 */
export function stripMarkdownCodeFences(raw: string): string {
  const trimmed = raw.trim();
  const fenced = trimmed.match(/^```(?:json)?\s*\n([\s\S]*?)\n```$/i);
  if (fenced && typeof fenced[1] === 'string') {
    return fenced[1].trim();
  }
  return trimmed;
}

export function parseAndValidateAIJson<T>(rawText: string, schema: z.ZodType<T>): T {
  const cleaned = stripMarkdownCodeFences(rawText);
  if (!cleaned) {
    throw new AIProviderError(
      'AI_MALFORMED_OUTPUT',
      'AI provider returned an empty response.',
      false,
    );
  }

  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(cleaned);
  } catch {
    throw new AIProviderError(
      'AI_MALFORMED_OUTPUT',
      'AI provider returned invalid JSON that could not be parsed.',
      false,
    );
  }

  const result = schema.safeParse(parsedJson);
  if (!result.success) {
    const issueSummary = result.error.issues
      .map((i) => `${i.path.join('.') || 'root'}: ${i.message}`)
      .join('; ');
    throw new AIProviderError(
      'AI_INVALID_SCHEMA',
      `AI provider response failed schema validation: ${issueSummary}`,
      false,
    );
  }

  return result.data;
}
