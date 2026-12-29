import type { Job } from 'bullmq';
import { UnrecoverableError, Worker } from 'bullmq';
import { disconnectPrisma, env } from '../config';
import { AIProviderError } from '../ai/types';
import { processAIGenerationJob, type AIJobKind } from '../ai/services/ai.service';
import {
  AI_EXPLANATION_QUEUE_NAME,
  AI_FIX_QUEUE_NAME,
  type AIJobPayload,
} from '../queues/ai.queue';
import { createRedisConnection } from '../queues/scan.queue';
import { startWorkerHeartbeat } from '../utils/heartbeat';

async function runJob(
  kind: AIJobKind,
  job: Job<AIJobPayload>,
  signal: AbortSignal,
): Promise<{ findingId: string; kind: AIJobKind }> {
  try {
    await processAIGenerationJob(job.data.findingId, kind, { signal });
    return { findingId: job.data.findingId, kind };
  } catch (err) {
    // Never retry non-retryable failures (missing/invalid key, quota exhausted, malformed output).
    if (err instanceof AIProviderError && !err.retryable) {
      throw new UnrecoverableError(`${err.code}: ${err.message}`);
    }
    throw err;
  }
}

function startAIWorkers(): void {
  if (!env.REDIS_URL) {
    console.error('[SecureLens AI Worker] REDIS_URL is required to start the AI worker.');
    process.exit(1);
  }

  const connection = createRedisConnection(env.REDIS_URL);
  const activeAbortControllers = new Set<AbortController>();
  const heartbeat = startWorkerHeartbeat(env.WORKER_HEARTBEAT_PATH);

  const makeWorker = (queueName: string, kind: AIJobKind) => {
    const worker = new Worker<AIJobPayload>(
      queueName,
      async (job) => {
        const controller = new AbortController();
        activeAbortControllers.add(controller);
        console.info(
          `[SecureLens AI Worker] Processing ${kind} job ${job.id} (findingId=${job.data.findingId})`,
        );
        try {
          const result = await runJob(kind, job, controller.signal);
          console.info(
            `[SecureLens AI Worker] Completed ${kind} for finding ${job.data.findingId}`,
          );
          return result;
        } finally {
          activeAbortControllers.delete(controller);
        }
      },
      {
        connection,
        concurrency: env.AI_WORKER_CONCURRENCY,
      },
    );

    worker.on('failed', (job, err) => {
      console.error(
        `[SecureLens AI Worker] ${kind} job ${job?.id ?? 'unknown'} failed: ${err.message}`,
      );
    });

    worker.on('error', (err) => {
      console.error(`[SecureLens AI Worker] ${kind} worker error:`, err.message);
    });

    return worker;
  };

  const explanationWorker = makeWorker(AI_EXPLANATION_QUEUE_NAME, 'explanation');
  const fixWorker = makeWorker(AI_FIX_QUEUE_NAME, 'fix');

  console.info(
    `[SecureLens AI Worker] Listening on "${AI_EXPLANATION_QUEUE_NAME}" & "${AI_FIX_QUEUE_NAME}" (concurrency=${env.AI_WORKER_CONCURRENCY})`,
  );

  let isShuttingDown = false;
  const shutdown = async (signal: string) => {
    if (isShuttingDown) return;
    isShuttingDown = true;
    console.info(`[SecureLens AI Worker] Received ${signal}. Shutting down gracefully...`);
    for (const controller of activeAbortControllers) {
      controller.abort();
    }
    await heartbeat.stop();
    await Promise.all([explanationWorker.close(), fixWorker.close()]);
    await connection.quit().catch(() => {
      connection.disconnect();
    });
    await disconnectPrisma();
    console.info('[SecureLens AI Worker] Shutdown complete.');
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
  startAIWorkers();
}
