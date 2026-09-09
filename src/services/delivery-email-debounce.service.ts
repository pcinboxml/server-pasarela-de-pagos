import { cacheDel, cacheGetJson, cacheSetJson } from "../infra/redis/cache.util";
import { enqueueDebouncedDeliveryEmail } from "../queues/delivery-email-debounce.queue";
import { notifyDeliveryStatusEmailFireAndForget } from "./delivery-status-email.service";

const DEFAULT_DEBOUNCE_MS = 45_000;
const memoryTimers = new Map<string, NodeJS.Timeout>();

export type ScheduleDebouncedDeliveryEmailParams = {
  orderId: number;
  status: string;
  /** Ignorados a propósito: el correo se consolida a nivel orden. */
  idShipment?: number | null;
  idSale?: number | null;
};

type PendingDeliveryEmail = {
  orderId: number;
  status: string;
  token: string;
  redisKey: string;
  scheduledAt: number;
};

export function getDeliveryEmailDebounceMs(): number {
  const parsed = Number(process.env.DELIVERY_EMAIL_DEBOUNCE_MS ?? DEFAULT_DEBOUNCE_MS);
  if (!Number.isFinite(parsed) || parsed < 0) return DEFAULT_DEBOUNCE_MS;
  return Math.floor(parsed);
}

/** Una sola cola por orden: varios cambios de envío/producto → un correo. */
function buildRedisKey(orderId: number): string {
  return `delivery-email:debounce:${orderId}`;
}

/**
 * Programa un único correo tras X ms sin nuevos cambios de estatus
 * en la misma orden. Persistente vía Redis + BullMQ (o timer local).
 * Sobrevive a refresh/logout del admin.
 */
export async function scheduleDebouncedDeliveryEmail(
  params: ScheduleDebouncedDeliveryEmailParams,
): Promise<void> {
  const orderId = Number(params.orderId);
  const status = String(params.status || "").trim();
  if (!Number.isFinite(orderId) || orderId <= 0 || !status) return;

  const debounceMs = getDeliveryEmailDebounceMs();

  if (debounceMs === 0) {
    notifyDeliveryStatusEmailFireAndForget({
      orderId,
      status,
      source: "auto",
    });
    return;
  }

  const redisKey = buildRedisKey(orderId);
  const token = `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  const pending: PendingDeliveryEmail = {
    orderId,
    status,
    token,
    redisKey,
    scheduledAt: Date.now(),
  };

  const ttlSec = Math.ceil(debounceMs / 1000) + 120;
  await cacheSetJson(redisKey, pending, ttlSec);

  const queued = await enqueueDebouncedDeliveryEmail(
    {
      orderId,
      status,
      token,
      redisKey,
    },
    debounceMs,
  );
  if (queued) {
    const existing = memoryTimers.get(redisKey);
    if (existing) {
      clearTimeout(existing);
      memoryTimers.delete(redisKey);
    }
    return;
  }

  // Fallback sin cola: timer en proceso + payload en Redis.
  const previous = memoryTimers.get(redisKey);
  if (previous) clearTimeout(previous);

  const timer = setTimeout(() => {
    memoryTimers.delete(redisKey);
    void flushDebouncedDeliveryEmail(pending);
  }, debounceMs);

  memoryTimers.set(redisKey, timer);

  console.log(
    `[delivery-email-debounce] Orden ${orderId} status=${status} en ${debounceMs}ms (memoria+redis, scope=order)`,
  );
}

export async function flushDebouncedDeliveryEmail(
  job: Pick<PendingDeliveryEmail, "orderId" | "status" | "token" | "redisKey">,
): Promise<void> {
  const current = await cacheGetJson<PendingDeliveryEmail>(job.redisKey);

  // Si hay un payload más nuevo en Redis, este flush quedó obsoleto.
  if (current && current.token !== job.token) {
    console.log(
      `[delivery-email-debounce] Skip obsoleto orden=${job.orderId} (token distinto)`,
    );
    return;
  }

  await cacheDel(job.redisKey);

  // Siempre correo de orden completa (sin idShipment/idSale).
  notifyDeliveryStatusEmailFireAndForget({
    orderId: job.orderId,
    status: job.status,
    source: "auto",
  });
}
