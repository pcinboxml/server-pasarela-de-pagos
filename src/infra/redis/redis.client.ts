import Redis from "ioredis";

let client: Redis | null = null;
let connectPromise: Promise<Redis | null> | null = null;

export function isRedisConfigured(): boolean {
  return Boolean(process.env.REDIS_URL?.trim());
}

export function getRedisKeyPrefix(): string {
  return process.env.REDIS_KEY_PREFIX?.trim() || "pasarela:";
}

export function getRedisClient(): Redis | null {
  if (!isRedisConfigured()) return null;

  if (!client) {
    client = new Redis(process.env.REDIS_URL!.trim(), {
      lazyConnect: true,
      maxRetriesPerRequest: 2,
      enableReadyCheck: true,
      connectTimeout: 5_000,
      keyPrefix: getRedisKeyPrefix(),
      retryStrategy(times) {
        if (times > 20) return null;
        return Math.min(times * 200, 2_000);
      },
    });

    client.on("error", (error) => {
      console.error(`[redis][pasarela] ${error.message}`);
    });
  }

  return client;
}

export async function ensureRedisConnected(): Promise<Redis | null> {
  const redis = getRedisClient();
  if (!redis) return null;

  if (redis.status === "ready") return redis;

  if (!connectPromise) {
    connectPromise = redis
      .connect()
      .then(() => redis)
      .catch(() => null)
      .finally(() => {
        connectPromise = null;
      });
  }

  return connectPromise;
}

export async function redisPing(): Promise<boolean> {
  try {
    const redis = await ensureRedisConnected();
    if (!redis) return false;
    return (await redis.ping()) === "PONG";
  } catch {
    return false;
  }
}

export async function closeRedisClient(): Promise<void> {
  if (!client) return;
  const current = client;
  client = null;
  connectPromise = null;
  try {
    await current.quit();
  } catch {
    current.disconnect();
  }
}
