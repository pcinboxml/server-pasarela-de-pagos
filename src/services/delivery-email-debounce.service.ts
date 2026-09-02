import { cacheDel, cacheGetJson, cacheSetJson } from "../infra/redis/cache.util";
import { enqueueDebouncedDeliveryEmail } from "../queues/delivery-email-debounce.queue";
import { notifyDeliveryStatusEmailFireAndForget } from "./delivery-status-email.service";

const DEFAULT_DEBOUNCE_MS = 45_000;
const memoryTimers = new Map<string, NodeJS.Timeout>();

export type ScheduleDebouncedDeliveryEmailParams = {
  orderId: number;
  status: string;
  idShipment?: number | null;
  idSale?: number | null;
};

type PendingDeliveryEmail = ScheduleDebouncedDeliveryEmailParams & {
  token: string;
  redisKey: string;
  scheduledAt: number;
};

export function getDeliveryEmailDebounceMs(): number {
  const parsed = Number(process.env.DELIVERY_EMAIL_DEBOUNCE_MS ?? DEFAULT_DEBOUNCE_MS);
  if (!Number.isFinite(parsed) || parsed < 0) return DEFAULT_DEBOUNCE_MS;
  return Math.floor(parsed);
}

function buildRedisKey(
  orderId: number,
  idShipment?: number | null,
  idSale?: number | null,
): string {
  if (idSale != null && Number.isFinite(Number(idSale))) {
    return `delivery-email:debounce:${orderId}:sale:${Number(idSale)}`;
  }
  const shipmentPart =
    idShipment != null && Number.isFinite(Number(idShipment))
      ? Number(idShipment)
      : "order";
  return `delivery-email:debounce:${orderId}:${shipmentPart}`;
}

/**
 * Programa un único correo tras X ms sin nuevos cambios de estatus
 * para el mismo order+shipment. Persistente vía Redis + BullMQ (o timer local).
 * Sobrevive a refresh/logout del admin.
 */
export async function scheduleDebouncedDeliveryEmail(
  params: ScheduleDebouncedDeliveryEmailParams,
): Promise<void> {
  const orderId = Number(params.orderId);
  const status = String(params.status || "").trim();
  if (!Number.isFinite(orderId) || orderId <= 0 || !status) return;

  const debounceMs = getDeliveryEmailDebounceMs();
  const idShipment =
    params.idShipment != null && Number.isFinite(Number(params.idShipment))
      ? Number(params.idShipment)
      : null;
  const idSale =
    params.idSale != null && Number.isFinite(Number(params.idSale))
      ? Number(params.idSale)
      : null;

  if (debounceMs === 0) {
    notifyDeliveryStatusEmailFireAndForget({
      orderId,
      status,
      source: "auto",
      ...(idShipment != null ? { idShipment } : {}),
      ...(idSale != null ? { idSale } : {}),
    });
    return;
  }

  const redisKey = buildRedisKey(orderId, idShipment, idSale);
  const token = `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  const pending: PendingDeliveryEmail = {
    orderId,
    status,
    idShipment,
    idSale,
    token,
    redisKey,
    scheduledAt: Date.now(),
  };

  const ttlSec = Math.ceil(debounceMs / 1000) + 120;
  await cacheSetJson(redisKey, pending, ttlSec);

  const queued = await enqueueDebouncedDeliveryEmail(pending, debounceMs);
  if (queued) {
    const existing = memoryTimers.get(redisKey);
    if (existing) {
      clearTimeout(existing);
      memoryTimers.delete(redisKey);
    }
    return;
  }

  // Fallback sin cola: timer en proceso + payload en Redis (sobrevive logout del admin;
  // si cae el proceso de Node, el próximo cambio reprograma).
  const previous = memoryTimers.get(redisKey);
  if (previous) clearTimeout(previous);

  const timer = setTimeout(() => {
    memoryTimers.delete(redisKey);
    void flushDebouncedDeliveryEmail(pending);
  }, debounceMs);

  memoryTimers.set(redisKey, timer);

  console.log(
    `[delivery-email-debounce] Orden ${orderId} status=${status} en ${debounceMs}ms (memoria+redis)`,
  );
}

export async function flushDebouncedDeliveryEmail(
  job: Pick<
    PendingDeliveryEmail,
    "orderId" | "status" | "idShipment" | "idSale" | "token" | "redisKey"
  >,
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

  notifyDeliveryStatusEmailFireAndForget({
    orderId: job.orderId,
    status: job.status,
    source: "auto",
    ...(job.idShipment != null ? { idShipment: job.idShipment } : {}),
    ...(job.idSale != null ? { idSale: job.idSale } : {}),
  });
}
