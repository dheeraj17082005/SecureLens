import { spawn } from 'node:child_process';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { FindingSeverity } from '@securelens/shared';
import { isSecretFindingMetadata, redactSecrets } from '../ai/services/secret-redaction.service';
import { removeDirectorySafely } from './archive.service';

export interface SemgrepRunOptions {
  binary: string;
  configs: string[];
  targetDir: string;
  timeoutMs: number;
  maxOutputBytes: number;
  maxTargetBytes?: number;
  signal?: AbortSignal;
}

export interface ParsedFindingInput {
  ruleId: string;
  title: string;
  severity: FindingSeverity;
  filePath: string;
  lineNumber: number;
  endLine: number | null;
  column: number | null;
  endColumn: number | null;
  description: string;
  codeSnippet: string | null;
  cwe: string[];
  owasp: string[];
  confidence: string | null;
  metadata: Record<string, unknown> | null;
}

export interface SemgrepRawResult {
  check_id?: unknown;
  path?: unknown;
  start?: { line?: unknown; col?: unknown };
  end?: { line?: unknown; col?: unknown };
  extra?: {
    message?: unknown;
    severity?: unknown;
    lines?: unknown;
    metadata?: Record<string, unknown>;
  };
}

export interface SemgrepRawOutput {
  version?: string;
  results?: SemgrepRawResult[];
  errors?: Array<{ message?: string; level?: string; type?: unknown }>;
}

export class SemgrepExecutionError extends Error {
  public readonly code: string;
  public readonly stderr?: string;

  constructor(code: string, message: string, stderr?: string) {
    super(message);
    this.name = 'SemgrepExecutionError';
    this.code = code;
    this.stderr = stderr;
  }
}

/**
 * Simple in-process semaphore to bound concurrent Semgrep subprocesses per worker.
 */
class ConcurrencyLimiter {
  private active = 0;
  private queue: Array<() => void> = [];

  constructor(private readonly maxConcurrent: number) {}

  async run<T>(task: () => Promise<T>): Promise<T> {
    if (this.active >= this.maxConcurrent) {
      await new Promise<void>((resolve) => {
        this.queue.push(resolve);
      });
    }

    this.active += 1;
    try {
      return await task();
    } finally {
      this.active -= 1;
      const next = this.queue.shift();
      if (next) {
        next();
      }
    }
  }
}

let activeLimiter: ConcurrencyLimiter | undefined;

export function getSemgrepLimiter(maxConcurrency: number): ConcurrencyLimiter {
  if (!activeLimiter) {
    activeLimiter = new ConcurrencyLimiter(Math.max(1, maxConcurrency));
  }
  return activeLimiter;
}

function mapSeverity(rawSeverity: unknown): FindingSeverity {
  if (typeof rawSeverity !== 'string') {
    return 'INFO';
  }
  const normalized = rawSeverity.trim().toUpperCase();
  if (normalized === 'ERROR' || normalized === 'HIGH' || normalized === 'CRITICAL') {
    return 'ERROR';
  }
  if (normalized === 'WARNING' || normalized === 'WARN' || normalized === 'MEDIUM') {
    return 'WARNING';
  }
  return 'INFO';
}

function toStringArray(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value
      .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
      .map((item) => item.trim());
  }
  if (typeof value === 'string' && value.trim().length > 0) {
    return [value.trim()];
  }
  return [];
}

function deriveTitle(ruleId: string, metadata: Record<string, unknown> | undefined): string {
  if (metadata && typeof metadata.title === 'string' && metadata.title.trim().length > 0) {
    return metadata.title.trim().slice(0, 300);
  }
  const lastSegment = ruleId.split('.').pop() ?? ruleId;
  const humanized = lastSegment
    .replace(/[-_]+/g, ' ')
    .trim()
    .replace(/\b\w/g, (char) => char.toUpperCase());
  return (humanized || ruleId).slice(0, 300);
}

function toRelativeProjectPath(rawFilePath: string, targetDir: string): string {
  const resolvedRoot = path.resolve(targetDir);
  const resolvedFile = path.isAbsolute(rawFilePath)
    ? path.resolve(rawFilePath)
    : path.resolve(resolvedRoot, rawFilePath);

  const relative = path.relative(resolvedRoot, resolvedFile);
  if (relative.startsWith('..') || path.isAbsolute(relative)) {
    // Fallback to basename to ensure server filesystem paths are never leaked.
    return path.basename(rawFilePath);
  }
  return relative.split(path.sep).join('/');
}

function parsePositiveInt(value: unknown, fallback: number | null): number | null {
  if (typeof value === 'number' && Number.isInteger(value) && value >= 1) {
    return value;
  }
  return fallback;
}

function normalizeRuleId(rawRuleId: string): string {
  const trimmed = rawRuleId.trim();
  if (!trimmed) {
    return 'unknown-rule';
  }
  // Semgrep prefixes custom local rule IDs with the config file path when invoked
  // with an absolute path (e.g. Users.name.repo.apps.api.rules.securelens-sqli-mysql2-taint).
  // Strip any leading filesystem prefix so server paths are never leaked in rule IDs.
  const localPrefixMatch = trimmed.match(/(?:^|\.)(securelens-[a-z0-9-]+)$/i);
  if (localPrefixMatch && typeof localPrefixMatch[1] === 'string') {
    return localPrefixMatch[1].slice(0, 255);
  }
  return trimmed.slice(0, 255);
}

/**
 * Parses real Semgrep JSON output into normalized, deduplicated finding records.
 * Never leaks absolute server filesystem paths.
 */
export function parseSemgrepOutput(rawJson: string, targetDir: string): ParsedFindingInput[] {
  let parsed: SemgrepRawOutput;
  try {
    parsed = JSON.parse(rawJson) as SemgrepRawOutput;
  } catch (err) {
    throw new SemgrepExecutionError(
      'SEMGREP_INVALID_JSON',
      `Failed to parse Semgrep JSON output: ${err instanceof Error ? err.message : 'Unknown error'}`,
    );
  }

  if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.results)) {
    throw new SemgrepExecutionError(
      'SEMGREP_UNEXPECTED_OUTPUT',
      'Semgrep output does not contain a valid results array.',
    );
  }

  const dedupeKeys = new Set<string>();
  const findings: ParsedFindingInput[] = [];

  for (const result of parsed.results) {
    const ruleId =
      typeof result.check_id === 'string' ? normalizeRuleId(result.check_id) : 'unknown-rule';

    const rawPath = typeof result.path === 'string' ? result.path : '';
    if (!rawPath) {
      continue;
    }

    const filePath = toRelativeProjectPath(rawPath, targetDir).slice(0, 1024);
    const lineNumber = parsePositiveInt(result.start?.line, 1) ?? 1;
    const endLine = parsePositiveInt(result.end?.line, null);
    const column = parsePositiveInt(result.start?.col, null);
    const endColumn = parsePositiveInt(result.end?.col, null);

    const extra = result.extra;
    const metadata =
      extra?.metadata && typeof extra.metadata === 'object' && !Array.isArray(extra.metadata)
        ? extra.metadata
        : undefined;

    const dedupeKey = `${ruleId}|${filePath}|${lineNumber}|${column ?? 0}`;
    if (dedupeKeys.has(dedupeKey)) {
      continue;
    }
    dedupeKeys.add(dedupeKey);

    const rawDescription =
      typeof extra?.message === 'string' && extra.message.trim().length > 0
        ? extra.message.trim()
        : `Finding reported by rule ${ruleId}`;
    // Redact any high-confidence secret literals echoed inside Semgrep messages or snippets
    // before persisting findings to PostgreSQL or returning them via the API.
    const description = redactSecrets(rawDescription, { isSecretFinding: false }).redactedText;

    const cwe = metadata ? toStringArray(metadata.cwe) : [];
    const owasp = metadata ? toStringArray(metadata.owasp) : [];
    const confidence =
      metadata && typeof metadata.confidence === 'string' && metadata.confidence.trim().length > 0
        ? metadata.confidence.trim().slice(0, 64)
        : null;

    const rawCodeSnippet =
      typeof extra?.lines === 'string' &&
      extra.lines.trim().length > 0 &&
      extra.lines.trim().toLowerCase() !== 'requires login'
        ? extra.lines
        : null;
    const isSecretFinding = isSecretFindingMetadata(ruleId, metadata ?? null);
    const codeSnippet = rawCodeSnippet
      ? redactSecrets(rawCodeSnippet, { isSecretFinding }).redactedText
      : null;

    findings.push({
      ruleId,
      title: deriveTitle(ruleId, metadata),
      severity: mapSeverity(extra?.severity),
      filePath,
      lineNumber,
      endLine,
      column,
      endColumn,
      description,
      codeSnippet,
      cwe,
      owasp,
      confidence,
      metadata: metadata ?? null,
    });
  }

  return findings;
}

/**
 * Builds a minimal, sanitized environment for Semgrep using a private per-scan
 * temp directory so host secrets and shared /tmp log files are never exposed.
 */
function buildSanitizedEnv(privateTempDir: string): NodeJS.ProcessEnv {
  return {
    PATH: process.env.PATH ?? '/usr/local/bin:/opt/homebrew/bin:/usr/bin:/bin',
    HOME: privateTempDir,
    TMPDIR: privateTempDir,
    SEMGREP_USER_LOG_FILE: path.join(privateTempDir, 'semgrep.log'),
    LANG: process.env.LANG ?? 'en_US.UTF-8',
    SEMGREP_SEND_METRICS: 'off',
    SEMGREP_ENABLE_VERSION_CHECK: '0',
    NO_COLOR: '1',
  };
}

const DEFAULT_MAX_TARGET_BYTES = 1_000_000;

/**
 * Executes the Semgrep CLI using spawn (shell: false) with bounded memory,
 * per-scan private temp directory, timeout enforcement, sanitized environment,
 * and graceful termination.
 */
export async function executeSemgrepScan(
  options: SemgrepRunOptions,
): Promise<ParsedFindingInput[]> {
  const resolvedTarget = path.resolve(options.targetDir);

  if (options.configs.length === 0) {
    throw new SemgrepExecutionError(
      'SEMGREP_CONFIG_MISSING',
      'At least one Semgrep rule configuration must be specified.',
    );
  }

  const perFileTimeoutSec = Math.max(1, Math.min(30, Math.floor(options.timeoutMs / 1000)));
  const maxTargetBytes = Math.max(1024, options.maxTargetBytes ?? DEFAULT_MAX_TARGET_BYTES);

  const args: string[] = ['scan'];
  for (const config of options.configs) {
    args.push('--config', config);
  }
  args.push(
    '--json',
    '--metrics=off',
    '--no-git-ignore',
    `--timeout=${perFileTimeoutSec}`,
    `--max-target-bytes=${maxTargetBytes}`,
    resolvedTarget,
  );

  // Create an isolated 0o700 temp directory for Semgrep HOME, TMPDIR, and log file.
  const privateTempDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'securelens-semgrep-'));

  try {
    return await new Promise<ParsedFindingInput[]>((resolve, reject) => {
      let stdoutBytes = 0;
      let stderrBytes = 0;
      const stdoutChunks: Buffer[] = [];
      const stderrChunks: Buffer[] = [];
      let settled = false;
      let timedOut = false;

      let child: ReturnType<typeof spawn>;
      try {
        child = spawn(options.binary, args, {
          cwd: resolvedTarget,
          shell: false,
          env: buildSanitizedEnv(privateTempDir),
          stdio: ['ignore', 'pipe', 'pipe'],
        });
      } catch (spawnErr) {
        reject(
          new SemgrepExecutionError(
            'SEMGREP_SPAWN_ERROR',
            `Failed to spawn Semgrep binary (${options.binary}): ${
              spawnErr instanceof Error ? spawnErr.message : String(spawnErr)
            }`,
          ),
        );
        return;
      }

      const killChild = () => {
        if (child.exitCode === null && !child.killed) {
          child.kill('SIGTERM');
          const hardKill = setTimeout(() => {
            if (child.exitCode === null) {
              child.kill('SIGKILL');
            }
          }, 3000);
          hardKill.unref();
        }
      };

      const fail = (error: Error) => {
        if (settled) return;
        settled = true;
        clearTimeout(timeoutTimer);
        options.signal?.removeEventListener('abort', onAbort);
        killChild();
        reject(error);
      };

      const onAbort = () => {
        fail(new SemgrepExecutionError('SEMGREP_ABORTED', 'Semgrep scan was aborted.'));
      };

      options.signal?.addEventListener('abort', onAbort, { once: true });

      const timeoutTimer = setTimeout(() => {
        timedOut = true;
        fail(
          new SemgrepExecutionError(
            'SEMGREP_TIMEOUT',
            `Semgrep scan timed out after ${options.timeoutMs}ms.`,
          ),
        );
      }, options.timeoutMs);
      timeoutTimer.unref();

      child.stdout?.on('data', (chunk: Buffer) => {
        stdoutBytes += chunk.length;
        if (stdoutBytes > options.maxOutputBytes) {
          fail(
            new SemgrepExecutionError(
              'SEMGREP_OUTPUT_TOO_LARGE',
              `Semgrep stdout exceeded limit (${options.maxOutputBytes} bytes).`,
            ),
          );
          return;
        }
        stdoutChunks.push(chunk);
      });

      child.stderr?.on('data', (chunk: Buffer) => {
        stderrBytes += chunk.length;
        // Cap stderr retained in memory so verbose warnings cannot exhaust memory.
        if (stderrBytes <= 1024 * 1024) {
          stderrChunks.push(chunk);
        }
      });

      child.on('error', (err) => {
        fail(
          new SemgrepExecutionError(
            'SEMGREP_SPAWN_ERROR',
            `Failed to execute Semgrep binary (${options.binary}): ${err.message}`,
          ),
        );
      });

      child.on('close', (exitCode) => {
        if (settled) return;
        clearTimeout(timeoutTimer);
        options.signal?.removeEventListener('abort', onAbort);

        const stdout = Buffer.concat(stdoutChunks).toString('utf8');
        const stderr = Buffer.concat(stderrChunks).toString('utf8').trim();

        if (timedOut) {
          settled = true;
          reject(
            new SemgrepExecutionError(
              'SEMGREP_TIMEOUT',
              `Semgrep scan timed out after ${options.timeoutMs}ms.`,
              stderr,
            ),
          );
          return;
        }

        // Semgrep exits with 0 when scan completes (with or without findings unless --error is passed).
        // Any non-zero exit code indicates an execution/configuration failure.
        if (exitCode !== 0) {
          settled = true;
          reject(
            new SemgrepExecutionError(
              'SEMGREP_NON_ZERO_EXIT',
              `Semgrep exited with code ${String(exitCode)}${stderr ? `: ${stderr.slice(0, 500)}` : ''}`,
              stderr,
            ),
          );
          return;
        }

        try {
          const findings = parseSemgrepOutput(stdout, resolvedTarget);
          settled = true;
          resolve(findings);
        } catch (parseErr) {
          settled = true;
          reject(parseErr);
        }
      });
    });
  } finally {
    await removeDirectorySafely(privateTempDir);
  }
}

export function parseConfigList(rawConfigs: string): string[] {
  return rawConfigs
    .split(',')
    .map((item) => item.trim())
    .filter((item) => item.length > 0);
}
