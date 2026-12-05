import { PaymentRefund } from "mercadopago";
import { prisma } from "../db/prismaClient";
import ApiOpenPay from "../config/openpay";
import { sdkMp } from "../config/mercadopago";

export type LateRefundResult = { refunded: boolean; message: string };

/** Marca en failureReason para reconocer pagos recibidos con la venta ya cancelada. */
export const LATE_PAYMENT_MARKER = "después de cancelar la venta";

const REASON_OK =
  "Pago recibido después de cancelar la venta; se reembolsó automáticamente.";
const REASON_FAIL =
  "Pago recibido después de cancelar la venta. El reembolso automático falló; reembolsa manualmente desde el panel del proveedor.";

/**
 * La venta POS ya estaba cancelada cuando el cliente pagó. Se reembolsa el cargo completo.
 * Si el proveedor no lo permite (p. ej. efectivo o SPEI en OpenPay) queda marcado para
 * reembolso manual: el historial del POS lo muestra como alerta.
 */
export async function refundLatePayment(
  referencia: string,
  provider: "mercadopago" | "openpay",
  paymentId: string,
): Promise<LateRefundResult> {
  const link = await prisma.link_pagos.findFirst({ where: { referencia } });
  if (!link) return { refunded: false, message: "Link no encontrado" };
  if (link.status === "refunded") {
    return { refunded: true, message: "Ya estaba reembolsado" };
  }

  try {
    if (provider === "mercadopago") {
      await new PaymentRefund(sdkMp).create({
        payment_id: paymentId,
        requestOptions: { idempotencyKey: `late-refund-${paymentId}` },
      });
    } else {
      await ApiOpenPay.post(
        `/${process.env.MERCHANT_ID_OPENPAY}/charges/${encodeURIComponent(paymentId)}/refund`,
        { description: "Pago recibido después de cancelar la venta POS" },
      );
    }
    await prisma.link_pagos.updateMany({
      where: { idLinkPago: link.idLinkPago },
      data: { status: "refunded", failureReason: REASON_OK, updatedAt: new Date() },
    });
    console.log("[late-refund] reembolsado", provider, referencia, paymentId);
    return { refunded: true, message: REASON_OK };
  } catch (error: any) {
    const detail = String(
      error?.response?.data?.description ||
        error?.response?.data?.message ||
        error?.message ||
        "error",
    ).slice(0, 120);
    console.error("[late-refund] falló", provider, referencia, paymentId, detail);
    await prisma.link_pagos.updateMany({
      where: { idLinkPago: link.idLinkPago },
      data: {
        failureReason: `${REASON_FAIL} (${detail})`.slice(0, 500),
        updatedAt: new Date(),
      },
    });
    return { refunded: false, message: REASON_FAIL };
  }
}

/**
 * Cobro duplicado: el link ya estaba pagado y entró otro pago aprobado distinto
 * (doble clic, dos pestañas, un segundo medio de pago). Se reembolsa solo el sobrante;
 * el pago original y la venta POS no se tocan.
 */
export async function refundDuplicatePayment(
  provider: "mercadopago" | "openpay",
  paymentId: string,
  referencia: string,
): Promise<boolean> {
  try {
    if (provider === "mercadopago") {
      await new PaymentRefund(sdkMp).create({
        payment_id: paymentId,
        requestOptions: { idempotencyKey: `dup-refund-${paymentId}` },
      });
    } else {
      await ApiOpenPay.post(
        `/${process.env.MERCHANT_ID_OPENPAY}/charges/${encodeURIComponent(paymentId)}/refund`,
        { description: "Cobro duplicado del mismo link de pago" },
      );
    }
    console.warn("[dup-refund] cobro duplicado reembolsado", provider, referencia, paymentId);
    return true;
  } catch (error: any) {
    console.error(
      "[dup-refund] REEMBOLSAR MANUALMENTE cobro duplicado",
      provider,
      referencia,
      paymentId,
      error?.response?.data?.description || error?.message,
    );
    return false;
  }
}
