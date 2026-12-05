import { ensureRedisConnected } from "../infra/redis/redis.client";

const memoryLocks = new Map<string, number>();

/**
 * Candado corto por link para que dos cobros simultáneos (doble clic, dos pestañas)
 * no pasen a la vez. Usa Redis si está configurado (varias instancias) y memoria si no.
 * Devuelve una función para liberarlo, o null si otro proceso ya lo tiene.
 */
export async function acquireLinkLock(
  key: string,
  ttlSec = 60,
): Promise<(() => Promise<void>) | null> {
  try {
    const redis = await ensureRedisConnected();
    if (redis) {
      const token = `${process.pid}:${Date.now()}`;
      const ok = await redis.set(`lock:${key}`, token, "EX", ttlSec, "NX");
      if (!ok) return null;
      return async () => {
        try {
          if ((await redis.get(`lock:${key}`)) === token) await redis.del(`lock:${key}`);
        } catch {
          /* expira solo por el TTL */
        }
      };
    }
  } catch {
    /* sin Redis: se usa el candado en memoria */
  }
  const now = Date.now();
  const until = memoryLocks.get(key);
  if (until && until > now) return null;
  memoryLocks.set(key, now + ttlSec * 1000);
  return async () => {
    memoryLocks.delete(key);
  };
}
