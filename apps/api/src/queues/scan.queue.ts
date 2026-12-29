import { Queue } from 'bullmq';
import IORedis from 'ioredis';
import { env } from '../config';
import { ServiceUnavailableError } from '../utils';

export const SCAN_QUEUE_NAME = 'securelens-scans';

export interface ScanJobPayload {
  scanId: string;
  archiveKey: string;
}

let redisConnection: IORedis | undefined;
let scanQueue: Queue<ScanJobPayload> | undefined;

export function createRedisConnection(redisUrl: string): IORedis {
  return new IORedis(redisUrl, {
    maxRetriesPerRequest: null,
    enableReadyCheck: true,
    lazyConnect: true,
  });
}

function getScanQueue(): Queue<ScanJobPayload> {
  if (!env.REDIS_URL) {
    throw new ServiceUnavailableError(
      'Scan queue is unavailable because REDIS_URL is not configured.',
    );
  }

  if (!scanQueue) {
    redisConnection = createRedisConnection(env.REDIS_URL);
    redisConnection.on('error', (err) => {
      console.error('[SecureLens Queue] Redis error:', err.message);
    });
    scanQueue = new Queue<ScanJobPayload>(SCAN_QUEUE_NAME, {
      connection: redisConnection,
      defaultJobOptions: {
        attempts: 3,
        backoff: {
          type: 'exponential',
          delay: 5000,
        },
        removeOnComplete: { count: 1000 },
        removeOnFail: { count: 1000 },
      },
    });
  }

  return scanQueue;
}

export interface EnqueueScanOptions {
  queue?: Pick<Queue<ScanJobPayload>, 'add'>;
  ensureReady?: () => Promise<void>;
}

/**
 * Enqueues a scan job using a deterministic jobId (`scan-${scanId}`) to prevent duplicates.
 * Never falls back to synchronous execution if Redis is unavailable.
 */
export async function enqueueScanJob(
  payload: ScanJobPayload,
  options?: EnqueueScanOptions,
): Promise<string> {
  const jobId = `scan-${payload.scanId}`;

  if (options?.queue) {
    if (options.ensureReady) {
      await options.ensureReady();
    }
    const job = await options.queue.add('process-scan', payload, { jobId });
    return job.id ?? jobId;
  }

  const queue = getScanQueue();
  try {
    if (redisConnection && redisConnection.status === 'wait') {
      await redisConnection.connect();
    }
    if (redisConnection && redisConnection.status !== 'ready') {
      await redisConnection.ping();
    }
    const job = await queue.add('process-scan', payload, { jobId });
    return job.id ?? jobId;
  } catch (err) {
    console.error('[SecureLens Queue] Failed to enqueue scan job:', err);
    throw new ServiceUnavailableError(
      'Scanning queue is currently unavailable. Please ensure Redis is running and try again.',
    );
  }
}

export async function closeScanQueue(): Promise<void> {
  if (scanQueue) {
    await scanQueue.close();
    scanQueue = undefined;
  }
  if (redisConnection) {
    await redisConnection.quit().catch(() => {
      redisConnection?.disconnect();
    });
    redisConnection = undefined;
  }
}
