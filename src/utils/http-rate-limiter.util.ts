import { NextFunction, Request, Response } from "express";
import { ensureRedisConnected } from "../infra/redis/redis.client";

type RateBucket = {
  timestamps: number[];
};

/**
 * IP del cliente. Con `trust proxy` configurado, Express ya calcula req.ip a partir del
 * X-Forwarded-For SOLO con los saltos de proxy confiables. No se lee la primera entrada del
 * encabezado: la controla el cliente y permitiría evadir límites y bloqueos rotándola.
 */
export function resolveClientIp(req: Request): string {
  return req.ip || req.socket.remoteAddress || "unknown";
}

function useRedisBackend(): boolean {
  const backend = (process.env.RATE_LIMIT_BACKEND || "auto").toLowerCase();
  if (backend === "memory") return false;
  if (backend === "redis") return true;
  return Boolean(process.env.REDIS_URL?.trim());
}

export class HttpRateLimiter {
  private readonly buckets = new Map<string, RateBucket>();

  constructor(
    private readonly maxRequests: number,
    private readonly windowMs: number,
    private readonly name: string,
  ) {}

  private consumeMemory(key: string): { allowed: boolean; retryAfterSec: number } {
    const now = Date.now();
    const bucket = this.buckets.get(key) ?? { timestamps: [] };
    bucket.timestamps = bucket.timestamps.filter(
      (timestamp) => now - timestamp < this.windowMs,
    );
    if (bucket.timestamps.length >= this.maxRequests) {
      return {
        allowed: false,
        retryAfterSec: Math.max(
          1,
          Math.ceil((this.windowMs - (now - bucket.timestamps[0]!)) / 1000),
        ),
      };
    }
    bucket.timestamps.push(now);
    this.buckets.set(key, bucket);
    return { allowed: true, retryAfterSec: 0 };
  }

  private async consumeRedis(
    key: string,
  ): Promise<{ allowed: boolean; retryAfterSec: number } | null> {
    const redis = await ensureRedisConnected();
    if (!redis) return null;
    const windowSec = Math.max(1, Math.ceil(this.windowMs / 1000));
    const bucketId = Math.floor(Date.now() / this.windowMs);
    const redisKey = `rl:${this.name}:${key}:${bucketId}`;
    const count = await redis.incr(redisKey);
    if (count === 1) await redis.expire(redisKey, windowSec);
    if (count > this.maxRequests) {
      const ttl = await redis.ttl(redisKey);
      return {
        allowed: false,
        retryAfterSec: Math.max(1, ttl > 0 ? ttl : windowSec),
      };
    }
    return { allowed: true, retryAfterSec: 0 };
  }

  middleware = async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    if (process.env.RATE_LIMIT_ENABLED === "false") {
      next();
      return;
    }

    const key = resolveClientIp(req);
    let decision = { allowed: true, retryAfterSec: 0 };

    if (useRedisBackend()) {
      const redisDecision = await this.consumeRedis(key);
      decision = redisDecision ?? this.consumeMemory(key);
    } else {
      decision = this.consumeMemory(key);
    }

    if (!decision.allowed) {
      res.setHeader("Retry-After", String(decision.retryAfterSec));
      res.status(429).json({
        ok: false,
        message: "Demasiadas solicitudes. Intenta de nuevo en unos momentos.",
        retryAfterSeconds: decision.retryAfterSec,
      });
      return;
    }

    next();
  };
}

export function createPathPrefixRateLimiter(
  prefixes: string[],
  limiter: HttpRateLimiter,
) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const path = req.path.toLowerCase();
    if (!prefixes.some((prefix) => path.startsWith(prefix.toLowerCase()))) {
      next();
      return;
    }
    void limiter.middleware(req, res, next);
  };
}
