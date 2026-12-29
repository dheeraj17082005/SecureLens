import { Queue } from 'bullmq';
import type IORedis from 'ioredis';
import { env } from '../config';
import { ServiceUnavailableError } from '../utils';
import type { AIJobKind } from '../ai/services/ai.service';
import { createRedisConnection } from './scan.queue';

export const AI_EXPLANATION_QUEUE_NAME = 'ai-explanation';
export const AI_FIX_QUEUE_NAME = 'ai-fix';

export interface AIJobPayload {
  findingId: string;
}

let aiRedisConnection: IORedis | undefined;
let explanationQueue: Queue<AIJobPayload> | undefined;
let fixQueue: Queue<AIJobPayload> | undefined;

function getAIQueue(kind: AIJobKind): Queue<AIJobPayload> {
  if (!env.REDIS_URL) {
    throw new ServiceUnavailableError(
      'AI job queue is unavailable because REDIS_URL is not configured.',
    );
  }

  if (!aiRedisConnection) {
    aiRedisConnection = createRedisConnection(env.REDIS_URL);
    aiRedisConnection.on('error', (err) => {
      console.error('[SecureLens AI Queue] Redis error:', err.message);
    });
  }

  const queueOptions = {
    connection: aiRedisConnection,
    defaultJobOptions: {
      attempts: 3,
      backoff: {
        type: 'exponential' as const,
        delay: 4000,
      },
      removeOnComplete: { count: 1000 },
      removeOnFail: { count: 1000 },
    },
  };

  if (kind === 'explanation') {
    if (!explanationQueue) {
      explanationQueue = new Queue<AIJobPayload>(AI_EXPLANATION_QUEUE_NAME, queueOptions);
    }
    return explanationQueue;
  }

  if (!fixQueue) {
    fixQueue = new Queue<AIJobPayload>(AI_FIX_QUEUE_NAME, queueOptions);
  }
  return fixQueue;
}

export async function enqueueAIJob(
  kind: AIJobKind,
  payload: AIJobPayload,
  options?: { queue?: Pick<Queue<AIJobPayload>, 'add'> },
): Promise<string> {
  const jobId = `ai-${kind}-${payload.findingId}`;

  if (options?.queue) {
    const job = await options.queue.add(`generate-${kind}`, payload, { jobId });
    return job.id ?? jobId;
  }

  const queue = getAIQueue(kind);
  try {
    if (aiRedisConnection && aiRedisConnection.status === 'wait') {
      await aiRedisConnection.connect();
    }
    if (aiRedisConnection && aiRedisConnection.status !== 'ready') {
      await aiRedisConnection.ping();
    }
    // If a previous attempt with the same deterministic jobId ended in a terminal state,
    // remove it so an explicit retry after claimAIInsightSlot can run cleanly.
    const existingJob = await queue.getJob(jobId);
    if (existingJob) {
      const state = await existingJob.getState();
      if (state === 'completed' || state === 'failed') {
        await existingJob.remove();
      }
    }
    const job = await queue.add(`generate-${kind}`, payload, { jobId });
    return job.id ?? jobId;
  } catch (err) {
    console.error('[SecureLens AI Queue] Failed to enqueue AI job:', err);
    throw new ServiceUnavailableError(
      'AI generation queue is currently unavailable. Please ensure Redis is running and try again.',
    );
  }
}

export async function closeAIQueues(): Promise<void> {
  await Promise.all([
    explanationQueue?.close().catch(() => undefined),
    fixQueue?.close().catch(() => undefined),
  ]);
  explanationQueue = undefined;
  fixQueue = undefined;
  if (aiRedisConnection) {
    await aiRedisConnection.quit().catch(() => {
      aiRedisConnection?.disconnect();
    });
    aiRedisConnection = undefined;
  }
}
