import { Prisma } from "@prisma/client";
import { prisma } from "../db/prismaClient";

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
