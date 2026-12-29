import fsp from 'node:fs/promises';
import path from 'node:path';

export interface HeartbeatHandle {
  stop: () => Promise<void>;
}

/**
 * Periodically updates a lightweight liveness heartbeat file so container orchestrators
 * can verify background worker health without exposing any network port.
 */
export function startWorkerHeartbeat(
  filePath: string | undefined,
  intervalMs = 15_000,
): HeartbeatHandle {
  if (!filePath) {
    return { stop: async () => undefined };
  }

  const resolvedPath = path.resolve(filePath);
  const writeBeat = async () => {
    try {
      await fsp.mkdir(path.dirname(resolvedPath), { recursive: true, mode: 0o700 });
      await fsp.writeFile(resolvedPath, String(Date.now()), 'utf8');
    } catch {
      // Heartbeat write failure should not crash an active worker loop.
    }
  };

  void writeBeat();
  const timer = setInterval(() => {
    void writeBeat();
  }, intervalMs);
  timer.unref();

  return {
    stop: async () => {
      clearInterval(timer);
      await fsp.unlink(resolvedPath).catch(() => undefined);
    },
  };
}
