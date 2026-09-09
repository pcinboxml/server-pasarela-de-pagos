import { ensureRedisConnected } from "./redis.client";

export async function cacheGetJson<T>(key: string): Promise<T | null> {
  try {
    const redis = await ensureRedisConnected();
    if (!redis) return null;
    const raw = await redis.get(key);
    if (!raw) return null;
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

export async function cacheSetJson(
  key: string,
  value: unknown,
  ttlSec: number,
): Promise<void> {
  try {
    const redis = await ensureRedisConnected();
    if (!redis) return;
    await redis.set(key, JSON.stringify(value), "EX", ttlSec);
  } catch {
    // fail-open
  }
}

export async function cacheSetNx(
  key: string,
  value: string,
  ttlSec: number,
): Promise<boolean | null> {
  try {
    const redis = await ensureRedisConnected();
    if (!redis) return null;
    const result = await redis.set(key, value, "EX", ttlSec, "NX");
    return result === "OK";
  } catch {
    return null;
  }
}

export async function cacheDel(key: string): Promise<void> {
  try {
    const redis = await ensureRedisConnected();
    if (!redis) return;
    await redis.del(key);
  } catch {
    // fail-open
  }
}
