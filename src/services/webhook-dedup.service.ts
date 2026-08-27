import { Prisma } from "@prisma/client";
import { prisma } from "../db/prismaClient";
import {
  cacheSetNx,
} from "../infra/redis/cache.util";
import { isRedisConfigured } from "../infra/redis/redis.client";

export type PaymentWebhookGateway = "openpay" | "mercadopago";

export type RegisterWebhookEventParams = {
  gateway: PaymentWebhookGateway;
  eventId: string;
  orderId?: number | null;
};

export type RegisterWebhookEventResult = "new" | "duplicate";

function isUniqueConstraintError(error: unknown): boolean {
  return (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === "P2002"
  );
}

export async function registerWebhookEvent(
  params: RegisterWebhookEventParams,
): Promise<RegisterWebhookEventResult> {
  const eventId = params.eventId.trim();
  if (!eventId) {
    return "new";
  }

  try {
    await prisma.payment_webhook_events.create({
      data: {
        gateway: params.gateway,
        eventId,
        orderId: params.orderId ?? null,
        processedAt: new Date(),
      },
    });

    return "new";
  } catch (error) {
    if (isUniqueConstraintError(error)) {
      return "duplicate";
    }

    throw error;
  }
}

export function buildOpenPayWebhookEventId(event: {
  type?: string;
  transaction?: { id?: string; order_id?: string | number };
}): string {
  const type = String(event.type || "unknown");
  const transactionId = String(
    event.transaction?.id ?? event.transaction?.order_id ?? "no-tx",
  );
  return `${type}:${transactionId}`;
}

export function buildMercadoPagoWebhookEventId(
  paymentId: string,
  event: { action?: string; type?: string },
): string {
  const action = String(event.action ?? event.type ?? "payment");
  return `${paymentId}:${action}`;
}

/** Redis SET NX + unique DB insert — evita procesar webhooks duplicados. */
export async function shouldProcessWebhookEvent(
  params: RegisterWebhookEventParams,
): Promise<boolean> {
  const eventId = params.eventId.trim();
  if (!eventId) return true;

  if (isRedisConfigured()) {
    const redisKey = `webhook:${params.gateway}:${eventId}`;
    const acquired = await cacheSetNx(redisKey, "1", 86_400);
    if (acquired === false) {
      return false;
    }
  }

  return (await registerWebhookEvent(params)) === "new";
}
