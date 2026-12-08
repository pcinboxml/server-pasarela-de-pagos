import { Payment } from "mercadopago";
import { Request } from "express";
import { sdkMp } from "../config/mercadopago";
import {
  emitPaymentWebhookSideEffects,
  isMercadoPagoWebhookActionable,
  mapMercadoPagoStatusToOrderStatus,
  processPaymentWebhook,
  PaymentWebhookInput,
  PaymentWebhookResult,
} from "./paymentWebhook.service";
import { isRetryableWebhookError } from "../utils/webhookRetry.util";
import {
  buildMercadoPagoWebhookEventId,
  shouldProcessWebhookEvent,
} from "./webhook-dedup.service";
import { extractCardLast4 } from "../templates/emailTheme";
import {
  handleMercadoPagoLinkPayment,
  MP_LINK_METADATA_KEY,
} from "./mercadopagoPosLink.service";

type MercadoPagoWebhookEvent = {
  type?: string;
  topic?: string;
  action?: string;
  data?: { id?: string | number };
  id?: string | number;
};

export function resolveMercadoPagoWebhookUrl(): string {
  const fromEnv = process.env.MP_WEBHOOK_URL?.trim();
  if (fromEnv) return fromEnv;

  const basePasarela = process.env.BASE_URL_PASARELA?.trim();
  if (basePasarela) {
    return `${basePasarela.replace(/\/$/, "")}/api/v1/mercadopago/webHookMP`;
  }

  return "https://server-pasarela-de-pagos-2e4098db43ab.herokuapp.com/api/v1/mercadopago/webHookMP";
}

export function parseMercadoPagoWebhookEvent(req: Request): MercadoPagoWebhookEvent {
  let payload: unknown = req.body;

  if (Buffer.isBuffer(payload)) {
    try {
      payload = JSON.parse(payload.toString("utf8"));
    } catch {
      payload = {};
    }
  } else if (typeof payload === "string" && payload.length > 0) {
    try {
      payload = JSON.parse(payload);
    } catch {
      payload = {};
    }
  }

  const event = (payload ?? {}) as MercadoPagoWebhookEvent;

  if (!event.type && typeof req.query?.topic === "string") {
    event.type = req.query.topic;
  }

  if (!event.data?.id) {
    const queryId = req.query?.["data.id"] ?? req.query?.id;
    if (queryId != null && String(queryId).length > 0) {
      event.data = { id: String(queryId) };
    }
  }

  return event;
}

export function extractMercadoPagoPaymentId(
  event: MercadoPagoWebhookEvent,
): string | null {
  const paymentId = event?.data?.id ?? event?.id;
  if (paymentId == null || paymentId === "") return null;
  return String(paymentId);
}

export async function syncMercadoPagoPaymentById(
  paymentId: string,
): Promise<PaymentWebhookResult | null> {
  const payment = new Payment(sdkMp);
  const respPayment = await payment.get({ id: paymentId });

  // Links de pago (POS / admin): no hay `order`, se resuelven contra link_pagos.
  if ((respPayment?.metadata as any)?.[MP_LINK_METADATA_KEY]) {
    await handleMercadoPagoLinkPayment(respPayment, paymentId);
    return null;
  }

  const status = respPayment?.status;
  if (!isMercadoPagoWebhookActionable(status)) {
    return null;
  }

  const orderStatus = mapMercadoPagoStatusToOrderStatus(status);
  if (!orderStatus) {
    return null;
  }

  const metadata = respPayment.metadata ?? {};
  const orderIdMeta = Number(metadata?.id_order ?? metadata?.idOrder);
  const userIdMeta = Number(metadata?.id_user ?? metadata?.idUser);

  if (!orderIdMeta) {
    console.warn("[webhook] MP: metadata sin id de orden", metadata);
    return null;
  }

  const webhookPayload: PaymentWebhookInput = {
    provider: "mercadopago",
    orderId: orderIdMeta,
    payMethod: "mercadopago",
    orderStatus,
    externalPaymentId: paymentId,
    paymentPlan: respPayment?.installments ?? null,
    updatedAt: respPayment?.date_approved?.toString() || new Date(),
  };

  if (userIdMeta) {
    webhookPayload.userId = userIdMeta;
  }

  if (orderStatus === "paid") {
    webhookPayload.paidAmount = Number(respPayment.transaction_amount ?? 0);
  }

  const cardLast4 =
    extractCardLast4(
      (respPayment as any)?.card?.last_four_digits ??
        (respPayment as any)?.card?.last_four ??
        (respPayment as any)?.card?.card_number ??
        null,
    ) ?? null;
  if (cardLast4) {
    webhookPayload.cardLast4 = cardLast4;
  }

  const eventId = buildMercadoPagoWebhookEventId(paymentId, {
    action: String(respPayment.status ?? orderStatus),
    type: "payment",
  });
  const shouldProcess = await shouldProcessWebhookEvent({
    gateway: "mercadopago",
    eventId,
    orderId: orderIdMeta,
  });
  if (!shouldProcess) {
    console.log("[webhook] MP: evento duplicado omitido", { paymentId, eventId });
    return null;
  }

  const result = await processPaymentWebhook(webhookPayload);
  emitPaymentWebhookSideEffects(result);
  return result;
}

export async function handleMercadoPagoWebhookRequest(
  req: Request,
): Promise<PaymentWebhookResult | null> {
  const event = parseMercadoPagoWebhookEvent(req);
  console.log("event", event);

  if (event.type !== "payment" && event.topic !== "payment") {
    return null;
  }

  const paymentId = extractMercadoPagoPaymentId(event);
  if (!paymentId) {
    return null;
  }

  try {
    return await syncMercadoPagoPaymentById(paymentId);
  } catch (error) {
    console.warn("[webhook] MP: no se pudo consultar el pago", {
      paymentId,
      error,
    });
    if (isRetryableWebhookError(error)) {
      throw error;
    }
    return null;
  }
}
