import path from 'node:path';
import dotenv from 'dotenv';
import { z } from 'zod';

// Load root monorepo `.env` first, then allow local app `.env` overrides if present.
dotenv.config({ path: path.resolve(process.cwd(), '../../.env') });
dotenv.config({ path: path.resolve(process.cwd(), '.env') });

const repoRootDir = path.resolve(__dirname, '../../../..');

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  DATABASE_URL: z
    .string({ required_error: 'DATABASE_URL is required.' })
    .min(1, 'DATABASE_URL cannot be empty.')
    .refine(
      (value) => value.startsWith('postgresql://') || value.startsWith('postgres://'),
      'DATABASE_URL must be a valid PostgreSQL connection string (postgresql:// or postgres://).',
    ),
  FRONTEND_URL: z
    .string({ required_error: 'FRONTEND_URL is required.' })
    .url('FRONTEND_URL must be a valid URL (e.g., http://localhost:3000).'),
  GEMINI_API_KEY: z.string().min(1).optional(),
  GEMINI_MODEL: z.string().min(1).default('gemini-3.8-flash'),
  GEMINI_TIMEOUT_MS: z.coerce.number().int().min(1000).max(120_000).default(30_000),
  GEMINI_MAX_OUTPUT_TOKENS: z.coerce.number().int().min(256).max(8192).default(2048),
  AI_CONTEXT_LINES_BEFORE: z.coerce.number().int().min(0).max(50).default(10),
  AI_CONTEXT_LINES_AFTER: z.coerce.number().int().min(0).max(50).default(10),
  AI_MAX_CONTEXT_CHARS: z.coerce.number().int().min(500).max(50_000).default(8000),
  AI_WORKER_CONCURRENCY: z.coerce.number().int().min(1).max(10).default(2),
  AI_STALE_GENERATION_MS: z.coerce.number().int().min(30_000).max(900_000).default(300_000),
  REDIS_URL: z
    .string()
    .refine(
      (value) => value.startsWith('redis://') || value.startsWith('rediss://'),
      'REDIS_URL must start with redis:// or rediss://.',
    )
    .optional(),

  // Storage & Upload limits (relative paths resolve against monorepo root regardless of cwd)
  UPLOAD_DIR: z
    .string()
    .min(1)
    .default(path.join(repoRootDir, 'uploads'))
    .transform((value) => (path.isAbsolute(value) ? value : path.resolve(repoRootDir, value))),
  STORAGE_DIR: z
    .string()
    .min(1)
    .default(path.join(repoRootDir, 'storage'))
    .transform((value) => (path.isAbsolute(value) ? value : path.resolve(repoRootDir, value))),
  MAX_UPLOAD_SIZE_BYTES: z.coerce
    .number()
    .int()
    .min(1024)
    .default(50 * 1024 * 1024), // 50 MB
  MAX_EXTRACTED_SIZE_BYTES: z.coerce
    .number()
    .int()
    .min(1024)
    .default(200 * 1024 * 1024), // 200 MB
  MAX_ARCHIVE_ENTRIES: z.coerce.number().int().min(1).max(100_000).default(10_000),
  MAX_EXTRACTED_FILE_SIZE_BYTES: z.coerce
    .number()
    .int()
    .min(1024)
    .default(25 * 1024 * 1024), // 25 MB
  MAX_COMPRESSION_RATIO: z.coerce.number().min(1).max(1000).default(100),

  // Semgrep scanner configuration
  SEMGREP_BIN: z.string().min(1).default('semgrep'),
  SEMGREP_CONFIGS: z
    .string()
    .min(1)
    .default('p/default,apps/api/rules/securelens-security.yml')
    .transform((raw) =>
      raw
        .split(',')
        .map((entry) => entry.trim())
        .filter(Boolean)
        .map((entry) => {
          // Leave Semgrep registry configs (e.g. p/default, r/...) and URLs untouched.
          if (/^(p|r|s)\//.test(entry) || /^https?:\/\//.test(entry) || path.isAbsolute(entry)) {
            return entry;
          }
          // Resolve local rule file paths against monorepo root regardless of worker cwd.
          return path.resolve(repoRootDir, entry);
        })
        .join(','),
    ),
  SEMGREP_TIMEOUT_MS: z.coerce.number().int().min(1000).max(900_000).default(300_000),
  SEMGREP_MAX_OUTPUT_BYTES: z.coerce
    .number()
    .int()
    .min(1024)
    .default(25 * 1024 * 1024), // 25 MB
  SEMGREP_MAX_CONCURRENCY: z.coerce.number().int().min(1).max(16).default(2),

  // Authentication & Sessions
  SESSION_SECRET: z
    .string()
    .min(32, 'SESSION_SECRET must be at least 32 characters long.')
    .default('dev-only-insecure-session-secret-change-me-in-env-32b'),
  SESSION_TTL_MS: z.coerce
    .number()
    .int()
    .min(60_000)
    .max(30 * 24 * 60 * 60 * 1000)
    .default(7 * 24 * 60 * 60 * 1000), // 7 days
  COOKIE_SECURE: z
    .enum(['true', 'false'])
    .optional()
    .transform((value) => (value === undefined ? undefined : value === 'true')),
  TRUST_PROXY: z.coerce.number().int().min(0).max(10).optional(),

  // Worker configuration & job execution mode
  // "queue" (default): BullMQ/Redis workers (production Docker Compose).
  // "inline": bounded in-process background execution for single-container free tiers (e.g. Render Free).
  JOB_EXECUTION_MODE: z.enum(['queue', 'inline']).default('queue'),
  SCAN_WORKER_CONCURRENCY: z.coerce.number().int().min(1).max(16).default(2),
  WORKER_HEARTBEAT_PATH: z.string().min(1).optional(),
});

export type EnvConfig = z.infer<typeof envSchema>;

function loadEnvConfig(): EnvConfig {
  const normalizedInput = {
    ...process.env,
    // Treat empty optional strings as undefined so validation stays predictable.
    GEMINI_API_KEY: process.env.GEMINI_API_KEY?.trim() || undefined,
    GEMINI_MODEL: process.env.GEMINI_MODEL?.trim() || undefined,
    REDIS_URL: process.env.REDIS_URL?.trim() || undefined,
    COOKIE_SECURE: process.env.COOKIE_SECURE?.trim().toLowerCase() || undefined,
    TRUST_PROXY: process.env.TRUST_PROXY?.trim() || undefined,
    WORKER_HEARTBEAT_PATH: process.env.WORKER_HEARTBEAT_PATH?.trim() || undefined,
  };

  const parsed = envSchema.safeParse(normalizedInput);

  if (!parsed.success) {
    const formattedErrors = parsed.error.issues
      .map((issue) => `  - ${issue.path.join('.') || 'env'}: ${issue.message}`)
      .join('\n');

    throw new Error(
      `Invalid environment configuration. Please check your .env file:\n${formattedErrors}`,
    );
  }

  // Fail fast in production if SESSION_SECRET is missing or left as the dev fallback.
  if (
    parsed.data.NODE_ENV === 'production' &&
    (!process.env.SESSION_SECRET?.trim() ||
      parsed.data.SESSION_SECRET === 'dev-only-insecure-session-secret-change-me-in-env-32b')
  ) {
    throw new Error(
      'Invalid environment configuration: SESSION_SECRET must be explicitly set to a strong random value (>=32 chars) in production.',
    );
  }

  return parsed.data;
}

export const env: EnvConfig = loadEnvConfig();
