import path from 'node:path';
import type { Job } from 'bullmq';
import { UnrecoverableError, Worker } from 'bullmq';
import { disconnectPrisma, env } from '../config';
import { SCAN_QUEUE_NAME, createRedisConnection, type ScanJobPayload } from '../queues/scan.queue';
import { markScanFailed, markScanRunning, persistScanFindings } from '../repositories';
import {
  ArchiveSecurityError,
  SemgrepExecutionError,
  extractArchiveSecurely,
  executeSemgrepScan,
  getSemgrepLimiter,
  parseConfigList,
  removeDirectorySafely,
} from '../services';
import { resolveArchivePath } from '../services/scan.service';
import { startWorkerHeartbeat } from '../utils/heartbeat';

export interface ProcessScanDeps {
  archivePath?: string;
  extractDir?: string;
  semgrepBinary?: string;
  semgrepConfigs?: string[];
  signal?: AbortSignal;
}

const UNRECOVERABLE_SEMGREP_CODES = new Set([
  'SEMGREP_CONFIG_MISSING',
  'SEMGREP_SPAWN_ERROR',
  'SEMGREP_INVALID_JSON',
  'SEMGREP_UNEXPECTED_OUTPUT',
  'SEMGREP_TIMEOUT',
  'SEMGREP_OUTPUT_TOO_LARGE',
]);

function toSafeScanErrorMessage(err: unknown): string {
  if (err instanceof ArchiveSecurityError) {
    return `Archive rejected (${err.code}). Verify the ZIP contains only valid project files within size limits.`;
  }

  if (err instanceof SemgrepExecutionError) {
    switch (err.code) {
      case 'SEMGREP_TIMEOUT':
        return 'Security scan timed out before completing.';
      case 'SEMGREP_OUTPUT_TOO_LARGE':
        return 'Security scan produced more output than the configured safety limit.';
      case 'SEMGREP_CONFIG_MISSING':
      case 'SEMGREP_SPAWN_ERROR':
        return 'Security scanner is misconfigured or unavailable on the server.';
      case 'SEMGREP_INVALID_JSON':
      case 'SEMGREP_UNEXPECTED_OUTPUT':
        return 'Security scanner returned an unexpected output format.';
      case 'SEMGREP_ABORTED':
        return 'Security scan was cancelled before completion.';
      default:
        return 'Security scanner failed to complete analysis.';
    }
  }

  return 'An unexpected error occurred while processing the scan.';
}

/**
 * Processes a single scan job end-to-end:
 * PENDING -> RUNNING -> extract -> Semgrep -> persist findings -> COMPLETED (or FAILED).
 */
export async function processScanJob(
  payload: ScanJobPayload,
  deps?: ProcessScanDeps,
): Promise<{ totalFindings: number }> {
  const { scanId, archiveKey } = payload;
  const archivePath = deps?.archivePath ?? resolveArchivePath(archiveKey);
  const extractDir =
    deps?.extractDir ?? path.join(path.resolve(env.STORAGE_DIR), 'scans', scanId, 'source');

  await markScanRunning(scanId);

  const limiter = getSemgrepLimiter(env.SEMGREP_MAX_CONCURRENCY);
  const configs = deps?.semgrepConfigs ?? parseConfigList(env.SEMGREP_CONFIGS);

  try {
    await extractArchiveSecurely(archivePath, extractDir, {
      maxExtractedSizeBytes: env.MAX_EXTRACTED_SIZE_BYTES,
      maxEntries: env.MAX_ARCHIVE_ENTRIES,
      maxFileSizeBytes: env.MAX_EXTRACTED_FILE_SIZE_BYTES,
      maxCompressionRatio: env.MAX_COMPRESSION_RATIO,
    });

    const findings = await limiter.run(() =>
      executeSemgrepScan({
        binary: deps?.semgrepBinary ?? env.SEMGREP_BIN,
        configs,
        targetDir: extractDir,
        timeoutMs: env.SEMGREP_TIMEOUT_MS,
        maxOutputBytes: env.SEMGREP_MAX_OUTPUT_BYTES,
        signal: deps?.signal,
      }),
    );

    const totalFindings = await persistScanFindings(scanId, findings);
    return { totalFindings };
  } catch (err) {
    // Log detailed diagnostic server-side; persist only sanitized messages for API clients.
    console.error(`[SecureLens Worker] Scan ${scanId} failed:`, err);
    const safeErrorMessage = toSafeScanErrorMessage(err);
    await markScanFailed(scanId, safeErrorMessage);

    // Do not retry permanently invalid archives, fatal configuration errors,
    // timeouts, or output-limit breaches (prevents 3x worker lockup on hostile ZIPs).
    if (err instanceof ArchiveSecurityError) {
      throw new UnrecoverableError(err.code);
    }

    if (err instanceof SemgrepExecutionError && UNRECOVERABLE_SEMGREP_CODES.has(err.code)) {
      throw new UnrecoverableError(err.code);
    }

    throw err;
  } finally {
    await removeDirectorySafely(extractDir);
  }
}

function startWorker(): void {
  if (!env.REDIS_URL) {
    console.error('[SecureLens Worker] REDIS_URL is required to start the scan worker.');
    process.exit(1);
  }

  const connection = createRedisConnection(env.REDIS_URL);
  const activeAbortControllers = new Set<AbortController>();
  const heartbeat = startWorkerHeartbeat(env.WORKER_HEARTBEAT_PATH);

  const worker = new Worker<ScanJobPayload>(
    SCAN_QUEUE_NAME,
    async (job: Job<ScanJobPayload>) => {
      const controller = new AbortController();
      activeAbortControllers.add(controller);
      console.info(`[SecureLens Worker] Processing scan job ${job.id} (scanId=${job.data.scanId})`);

      try {
        const result = await processScanJob(job.data, { signal: controller.signal });
        console.info(
          `[SecureLens Worker] Completed scan ${job.data.scanId} (${result.totalFindings} findings)`,
        );
        return result;
      } finally {
        activeAbortControllers.delete(controller);
      }
    },
    {
      connection,
      concurrency: env.SCAN_WORKER_CONCURRENCY,
    },
  );

  worker.on('failed', (job, err) => {
    console.error(`[SecureLens Worker] Job ${job?.id ?? 'unknown'} failed: ${err.message}`);
  });

  worker.on('error', (err) => {
    console.error('[SecureLens Worker] Worker error:', err.message);
  });

  console.info(
    `[SecureLens Worker] Listening on queue "${SCAN_QUEUE_NAME}" (concurrency=${env.SCAN_WORKER_CONCURRENCY})`,
  );

  let isShuttingDown = false;
  const shutdown = async (signal: string) => {
    if (isShuttingDown) return;
    isShuttingDown = true;

    console.info(`[SecureLens Worker] Received ${signal}. Shutting down gracefully...`);
    for (const controller of activeAbortControllers) {
      controller.abort();
    }

    await heartbeat.stop();
    await worker.close();
    await connection.quit().catch(() => {
      connection.disconnect();
    });
    await disconnectPrisma();
    console.info('[SecureLens Worker] Shutdown complete.');
    process.exit(0);
  };

  process.on('SIGINT', () => {
    void shutdown('SIGINT');
  });
  process.on('SIGTERM', () => {
    void shutdown('SIGTERM');
  });
}

if (require.main === module) {
  startWorker();
}
