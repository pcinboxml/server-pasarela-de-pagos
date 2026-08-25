import axios from "axios";
import { prisma } from "../db/prismaClient";
import { link_pagos_status } from "@prisma/client";

function resolvePcinboxServerBase(): string {
  const configured = process.env.API_URL_PCINBOX_SERVER?.trim().replace(
    /\/$/,
    "",
  );
  if (configured) return configured;
  if (
    process.env.NODE_ENV === "local" ||
    !process.env.NODE_ENV ||
    process.env.NODE_ENV === "development"
  ) {
    return "http://localhost:8000/api/v1";
  }
  return "";
}

function mapLinkStatus(
  eventType: string,
): link_pagos_status | null {
  switch (eventType) {
    case "charge.succeeded":
      return "paid";
    case "charge.failed":
    case "charge.rejected":
      return "failed";
    case "charge.cancelled":
      return "cancelled";
    case "charge.created":
      return "payment_pending";
    default:
      return null;
  }
}

/**
 * Webhook OpenPay para links `ORD-…` (admin Links de pago + POS).
 * Actualiza `link_pagos` y, si está pagado, intenta completar venta POS.
 */
export async function handleOpenPayLinkPagoWebhook(
  event: any,
  orderIdRaw: string,
): Promise<{ handled: boolean; posCompleted?: boolean }> {
  if (!event?.transaction) return { handled: false };

  const FINAL_EVENTS = [
    "charge.succeeded",
    "charge.failed",
    "charge.rejected",
    "charge.cancelled",
    "charge.refunded",
    "charge.charged_back",
  ];

  // También aceptar created para marcar pending
  if (
    !FINAL_EVENTS.includes(event.type) &&
    event.type !== "charge.created"
  ) {
    return { handled: false };
  }

  const link = await prisma.link_pagos.findFirst({
    where: { referencia: String(orderIdRaw) },
  });
  if (!link) {
    console.warn(
      `[openpay-link] No hay link_pagos con referencia ${orderIdRaw}`,
    );
    return { handled: true };
  }

  const statusPay = mapLinkStatus(event.type);
  if (!statusPay) return { handled: true };

  const payMethod = event.transaction.card
    ? event.transaction.card.type === "debit"
      ? "tarjeta_de_debito"
      : "tarjeta_de_credito"
    : event.transaction.payment_method?.type === "bank_transfer" ||
        event.transaction.payment_method?.type === "bank_account"
      ? "transferencia_bancaria"
      : event.transaction.payment_method?.type === "store"
        ? "oxxo"
        : "esperando";

  await prisma.link_pagos.updateMany({
    where: { idLinkPago: link.idLinkPago },
    data: {
      status: statusPay,
      pay_method: payMethod as any,
      transactionOP: String(event.transaction.id || ""),
      updatedAt: event.transaction.operation_date
        ? new Date(event.transaction.operation_date)
        : new Date(),
    },
  });

  if (event.type !== "charge.succeeded") {
    return { handled: true, posCompleted: false };
  }

  // Notificar pcinbox-server (si hay venta POS con este link)
  const base = resolvePcinboxServerBase();
  const secret = process.env.POS_INTERNAL_SECRET?.trim();
  if (!base || !secret) {
    console.warn(
      "[openpay-link] Falta API_URL_PCINBOX_SERVER o POS_INTERNAL_SECRET; no se auto-completa POS",
    );
    return { handled: true, posCompleted: false };
  }

  try {
    const res = await axios.post(
      `${base}/pos/internal/completeByOpenPayLink`,
      {
        idLinkPago: link.idLinkPago,
        linkReferencia: link.referencia,
      },
      {
        headers: { "X-POS-Internal-Secret": secret },
        timeout: 20000,
        validateStatus: () => true,
      },
    );
    if (res.status === 404) {
      // Link de pago genérico (admin), no es venta POS
      return { handled: true, posCompleted: false };
    }
    if (res.status >= 200 && res.status < 300 && res.data?.ok) {
      console.log(
        `[openpay-link] POS completado por webhook:`,
        res.data?.data?.folio || res.data?.message,
      );
      return { handled: true, posCompleted: true };
    }
    console.warn(
      "[openpay-link] Respuesta al completar POS:",
      res.status,
      res.data,
    );
  } catch (err) {
    console.error(
      "[openpay-link] Error notificando POS:",
      err instanceof Error ? err.message : err,
    );
  }

  return { handled: true, posCompleted: false };
}
