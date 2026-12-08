import axios from "axios";
import { prisma } from "../db/prismaClient";
import { link_pagos_status } from "@prisma/client";
import { openPayFailureMessage } from "./paymentFailureMessages";
import { describeOpenPayCharge } from "./paymentMethodInfo";
import { refundDuplicatePayment, refundLatePayment } from "./lateRefund.service";
import {
  notifyPosDispute,
  schedulePosNotifyRetry,
  type PosNotifyJob,
} from "./posNotify.service";

function resolvePcinboxServerBase(): string {
  const configured = process.env.API_URL_PCINBOX_SERVER?.trim().replace(
    /\/$/,
    "",
  );
  // Las rutas del POS cuelgan de /api/v1: si la variable viene solo con el dominio, se completa.
  if (configured) return /\/api\/v\d+$/i.test(configured) ? configured : `${configured}/api/v1`;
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
    case "charge.refunded":
      return "refunded";
    case "charge.charged_back":
      return "charged_back";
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

  // Segundo cargo aprobado distinto en un link ya pagado: se reembolsa el sobrante.
  if (
    statusPay === "paid" &&
    link.status === "paid" &&
    link.transactionOP &&
    String(link.transactionOP) !== String(event.transaction.id || "")
  ) {
    await refundDuplicatePayment(
      "openpay",
      String(event.transaction.id || ""),
      String(link.referencia),
    );
    return { handled: true, posCompleted: false };
  }

  // Un cargo ya reembolsado no vuelve a "pagado" por un evento repetido o tardío.
  if (
    (link.status === "refunded" || link.status === "charged_back") &&
    statusPay === "paid"
  ) {
    return { handled: true, posCompleted: false };
  }

  const info = describeOpenPayCharge(event.transaction);
  // Sin dato del método (p. ej. cargo recién creado) no se pisa lo ya guardado.
  const knownMethod = info.payMethod !== "esperando";

  await prisma.link_pagos.updateMany({
    where: { idLinkPago: link.idLinkPago },
    data: {
      status: statusPay,
      ...(knownMethod
        ? { pay_method: info.payMethod, payMethodDetail: info.detail }
        : {}),
      transactionOP: String(event.transaction.id || ""),
      // Pagos (meses) del cargo: 1 = contado. Si OpenPay cobra a meses, queda a la vista en el POS.
      ...(statusPay === "paid"
        ? { payment_plan: Number(event.transaction.payment_plan?.payments) || 1 }
        : {}),
      failureReason:
        statusPay === "failed" || statusPay === "cancelled"
          ? openPayFailureMessage(
              event.transaction.error_code,
              event.transaction.error_message,
            ).slice(0, 500)
          : statusPay === "paid"
            ? null
            : link.failureReason ?? null,
      updatedAt: event.transaction.operation_date
        ? new Date(event.transaction.operation_date)
        : new Date(),
    },
  });

  if (statusPay === "paid" && Number(event.transaction.payment_plan?.payments) > 1) {
    console.warn(
      `[openpay-link] ATENCIÓN: cobro a ${event.transaction.payment_plan?.payments} meses en ${link.referencia}; desactiva los meses sin intereses en OpenPay.`,
    );
  }

  // Contracargo confirmado: el POS marca la venta y deja el aviso visible para el admin.
  if (statusPay === "charged_back" && link.status !== "charged_back") {
    await notifyPosDispute({
      idLinkPago: Number(link.idLinkPago),
      linkReferencia: String(link.referencia),
      provider: "openpay",
      paymentId: String(event.transaction.id || ""),
      kind: "chargeback",
    });
  }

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

  const notifyJob: PosNotifyJob = {
    idLinkPago: Number(link.idLinkPago),
    linkReferencia: String(link.referencia),
    provider: "openpay",
    paymentId: String(event.transaction.id || ""),
    paymentDetail: info.detail ?? link.payMethodDetail ?? null,
  };
  try {
    const res = await axios.post(
      `${base}/pos/internal/completeByLink`,
      {
        idLinkPago: link.idLinkPago,
        linkReferencia: link.referencia,
        provider: "openpay",
        paymentDetail: info.detail ?? link.payMethodDetail ?? null,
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
    if (res.status === 409 && res.data?.code === "SALE_CANCELLED") {
      // La venta ya estaba cancelada: se devuelve el dinero al cliente.
      await refundLatePayment(
        link.referencia as string,
        "openpay",
        String(event.transaction.id || ""),
      );
      return { handled: true, posCompleted: false };
    }
    if (res.status === 409 && res.data?.code === "SALE_ALREADY_PAID") {
      // La venta ya se pagó con otro link (cambio de proveedor): este cobro se devuelve.
      await refundDuplicatePayment(
        "openpay",
        String(event.transaction.id || ""),
        link.referencia as string,
      );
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
    // Error transitorio de pcinbox-server: el aviso se reintenta desde la cola.
    if (res.status >= 500) await schedulePosNotifyRetry(notifyJob);
  } catch (err) {
    console.error(
      "[openpay-link] Error notificando POS:",
      err instanceof Error ? err.message : err,
    );
    await schedulePosNotifyRetry(notifyJob);
  }

  return { handled: true, posCompleted: false };
}
