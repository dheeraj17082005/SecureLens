import type { Server } from 'node:http';
import { createApp } from './app';
import { disconnectPrisma, env } from './config';
import { closeAIQueues } from './queues/ai.queue';
import { closeScanQueue } from './queues/scan.queue';

const app = createApp();

const server: Server = app.listen(env.PORT, () => {
  console.info(`[SecureLens API] Server running on http://localhost:${env.PORT} (${env.NODE_ENV})`);
});

let isShuttingDown = false;

async function shutdown(signal: string): Promise<void> {
  if (isShuttingDown) {
    return;
  }
  isShuttingDown = true;

  console.info(`[SecureLens API] Received ${signal}. Starting graceful shutdown...`);

  const forceExitTimer = setTimeout(() => {
    console.error('[SecureLens API] Graceful shutdown timed out. Forcing exit.');
    process.exit(1);
  }, 10_000);
  forceExitTimer.unref();

  server.close(async (closeError) => {
    try {
      await closeAIQueues();
      await closeScanQueue();
      await disconnectPrisma();
      if (closeError) {
        console.error('[SecureLens API] Error closing HTTP server:', closeError);
        process.exit(1);
      }
      console.info('[SecureLens API] Shutdown complete.');
      process.exit(0);
    } catch (disconnectError) {
      console.error('[SecureLens API] Error during shutdown:', disconnectError);
      process.exit(1);
    }
  });
}

process.on('SIGINT', () => {
  void shutdown('SIGINT');
});

process.on('SIGTERM', () => {
  void shutdown('SIGTERM');
});
