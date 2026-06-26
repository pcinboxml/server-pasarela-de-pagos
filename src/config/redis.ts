import type { ConnectionOptions } from "bullmq";

export function isQueueEnabled(): boolean {
  return (
    process.env.QUEUE_ENABLED !== "false" &&
    Boolean(process.env.REDIS_URL?.trim())
  );
}

export function getRedisConnectionOptions(): ConnectionOptions | null {
  if (!isQueueEnabled()) {
    return null;
  }

  return {
    url: process.env.REDIS_URL!.trim(),
    maxRetriesPerRequest: null,
    enableReadyCheck: false,
  };
}

/** @deprecated Usar getRedisConnectionOptions; BullMQ crea sus propias conexiones ioredis. */
export function getRedisConnection(): ConnectionOptions | null {
  return getRedisConnectionOptions();
}

export async function closeRedisConnection(): Promise<void> {
  // Las conexiones Redis las cierran Queue.close() y Worker.close().
}
