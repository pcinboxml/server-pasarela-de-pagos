import ApiOpenPay from "../config/openpay";
import { sdkMp } from "../config/mercadopago";
import { prisma } from "../db/prismaClient";
import { Payment, PaymentRefund } from "mercadopago";
import { emitEvent } from "../socket/socket.handler";
import { assertOrderWithinCancellationWindow } from "./orderCancellation.service";
import { assertOrderCancellable, getAdminOrderCancellationStatus } from "./order-cancellation.service";
import { sendCancellationEmailSafe } from "./cancellation-email.service";

export type OrderCancellationGateway = "mercadopago" | "openpay" | "manual";

export function resolveOrderCancellationGateway(order: {
  idPayMP: string | null;
  pay_method: string | null;
}): OrderCancellationGateway {
  if (order.idPayMP) {
    return "mercadopago";
  }

  const payMethod = String(order.pay_method || "").toLowerCase();
  if (payMethod === "mercadopago") {
    return "mercadopago";
  }

  if (
    payMethod === "tarjeta_de_credito" ||
    payMethod === "tarjeta_de_debito"
  ) {
    return "openpay";
  }

  return "manual";
}

async function markOrderCancelledLocally(
  idOrder: number,
  userId: number,
  meta?: { cancelReason?: string; manualOverride?: boolean; adminUserId?: number },
) {
  const cancelReason =
    meta?.cancelReason != null && String(meta.cancelReason).trim()
      ? String(meta.cancelReason).trim()
      : null;

  try {
    await prisma.order.update({
      where: { idOrder: Number(idOrder) },
      data: {
        status: "cancelled",
        updatedAt: new Date(),
        ...(cancelReason ? { cancelReason } : {}),
      },
    });
  } catch (error) {
    const message = extractErrorMessage(error);
    // QA sin migrate: no tumbar la cancelación si falta la columna cancelReason.
    if (
      cancelReason &&
      /cancelReason|Unknown column|Unknown arg/i.test(message)
    ) {
      console.warn(
        `[cancel] order=${idOrder}: no se pudo guardar cancelReason (${message}). Marcando sin motivo.`,
      );
      await prisma.order.update({
        where: { idOrder: Number(idOrder) },
        data: {
          status: "cancelled",
          updatedAt: new Date(),
        },
      });
    } else {
      throw error;
    }
  }

  await prisma.sales.updateMany({
    where: {
      userId: Number(userId),
      orderId: Number(idOrder),
    },
    data: {
      status: "cancelled",
      shipStatus: "cancelado",
      statusChangedAt: new Date(),
    },
  });

  await prisma.shipments.updateMany({
    where: { orderId: Number(idOrder) },
    data: {
      status: "cancelado",
      lastUpdated: new Date(),
      statusChangedAt: new Date(),
    },
  });

  emitEvent("cancelledCompra", {
    idOrder: Number(idOrder),
    idUser: Number(userId),
    status: "cancelado",
    cancelReason,
    manualOverride: meta?.manualOverride === true,
    adminUserId: meta?.adminUserId ?? null,
  });

  notifyDeliveryStatusEmailFireAndForget({
    orderId: Number(idOrder),
    status: "cancelado",
    source: "admin",
    force: true,
  });
}

async function refundMercadoPagoPayment(paymentId: string) {
  const payment = new Payment(sdkMp);
  const result = await payment.get({ id: paymentId });

  if (!result?.id) {
    throw new Error("Pago de Mercado Pago no encontrado");
  }

  const status = String(result.status ?? "").toLowerCase();
  if (status === "refunded" || status === "cancelled") {
    return;
  }

  if (status !== "approved") {
    throw new Error(
      `No se puede reembolsar un pago de Mercado Pago con estado: ${result.status}`,
    );
  }

  const refunded = new PaymentRefund(sdkMp);
  const refundedMP = await refunded.create({ payment_id: paymentId });

  if (!refundedMP?.id) {
    throw new Error(
      "No se pudo procesar el reembolso en Mercado Pago. Comunícate con PCInBOX.",
    );
  }
}

async function refundOpenPayCharge(idOrder: number) {
  const resp = await ApiOpenPay.get(
    `/${process.env.MERCHANT_ID_OPENPAY}/charges?order_id=${idOrder}`,
  );

  if (resp.status !== 200) {
    throw new Error("No se pudo consultar el cargo de OpenPay para reembolsar");
  }

  const charges = Array.isArray(resp.data) ? resp.data : [];
  const charge =
    charges.find(
      (item: { status?: string }) =>
        item.status === "completed" || item.status === "in_progress",
    ) ?? charges[0];

  if (!charge?.id) {
    throw new Error(
      "OpenPay no devolvió un cargo válido para esta orden (¿pago de prueba/sandbox?)",
    );
  }

  if (charge.status === "refunded" || charge.status === "cancelled") {
    return;
  }

  await ApiOpenPay.post(
    `/${process.env.MERCHANT_ID_OPENPAY}/charges/${charge.id}/refund`,
    {
      description: "Reembolso por cancelación de orden PCInbox",
    },
  );
}

function extractErrorMessage(error: unknown): string {
  if (error instanceof Error && error.message) return error.message;
  if (typeof error === "string" && error.trim()) return error;

  if (error && typeof error === "object") {
    const anyErr = error as Record<string, any>;
    const data = anyErr.response?.data;
    const fromResponse =
      data?.description ||
      data?.message ||
      data?.error_message ||
      data?.error ||
      (typeof data === "string" ? data : null);
    if (fromResponse != null && String(fromResponse).trim()) {
      return String(fromResponse);
    }
    if (anyErr.message) return String(anyErr.message);
    try {
      return JSON.stringify(error);
    } catch {
      /* ignore */
    }
  }

  return "Error al auto-cancelar orden";
}

export async function executeOrderCancellation(params: {
  idOrder: number;
  userId: number;
  cancelReason: string;
}) {
  const { idOrder, userId, cancelReason } = params;
  const trimmedReason = String(cancelReason || "").trim();

  if (!trimmedReason) {
    throw new Error("El motivo de cancelación es obligatorio");
  }

  await assertOrderCancellable(idOrder, userId);

  const order = await prisma.order.findFirst({
    where: {
      idOrder,
      userId,
    },
  });

  if (!order) {
    throw new Error(`Orden ${idOrder} no encontrada`);
  }

  const gateway = resolveOrderCancellationGateway(order);
  const orderStatus = String(order.status || "").toLowerCase();
  const isPaid = orderStatus === "paid" || orderStatus === "approved";

  let refunded = false;

  if (gateway === "mercadopago") {
    const paymentId = order.idPayMP?.toString();
    if (!paymentId) {
      throw new Error("La orden no tiene un pago de Mercado Pago asociado");
    }
    await refundMercadoPagoPayment(paymentId);
    refunded = true;
  } else if (gateway === "openpay") {
    await refundOpenPayCharge(idOrder);
    refunded = true;
  }

  await markOrderCancelledLocally(idOrder, userId, {
    cancelReason: trimmedReason,
  });

  sendCancellationEmailSafe({
    orderId: idOrder,
    refunded,
  });

  return {
    idOrder,
    idUser: userId,
    status: "cancelado" as const,
    gateway,
    refunded,
  };
}

/** Estados que jamás permiten cancelación/reembolso (ni con override admin). */
const HARD_BLOCKED_SHIPMENT_STATUSES = new Set(["entregado", "enviado"]);

export async function executeAdminOrderCancellation(params: {
  idOrder: number;
  adminUserId: number;
  cancelReason: string;
  manualOverride?: boolean;
}) {
  const { idOrder, adminUserId, cancelReason, manualOverride = false } = params;

  const order = await prisma.order.findFirst({
    where: { idOrder: Number(idOrder) },
    include: {
      shipments: { select: { status: true } },
    },
  });

  if (!order) {
    throw new Error(`Orden ${idOrder} no encontrada`);
  }

  const orderUserId = Number(order.userId);
  const orderStatus = String(order.status || "").toLowerCase();

  const hardBlockedShipment = order.shipments?.some((shipment) =>
    HARD_BLOCKED_SHIPMENT_STATUSES.has(
      String(shipment.status ?? "").toLowerCase().trim(),
    ),
  );

  if (hardBlockedShipment) {
    throw new Error(
      "No se puede cancelar ni reembolsar: el envío ya fue enviado o entregado (incluye licencia digital enviada).",
    );
  }

  if (!manualOverride) {
    const eligibility = await getAdminOrderCancellationStatus(idOrder);

    if (!eligibility?.canCancel) {
      throw new Error(
        eligibility?.reason || "No es posible cancelar la compra",
      );
    }
  } else {
    const eligibility = await getAdminOrderCancellationStatus(idOrder);
    if (
      eligibility &&
      !eligibility.canCancel &&
      (eligibility.code === "TECHSMART_WINDOW" ||
        eligibility.code === "TECHSMART_SENT")
    ) {
      throw new Error(eligibility.reason || "No es posible cancelar la compra");
    }
  }

  const gateway = resolveOrderCancellationGateway(order);
  const isPaid = orderStatus === "paid" || orderStatus === "approved";
  let refunded = false;

  let refunded = false;
  let refundError: string | undefined;

  if (isPaid && gateway !== "manual") {
    try {
      if (gateway === "mercadopago") {
        const paymentId = order.idPayMP?.toString();
        if (!paymentId) {
          throw new Error(
            "La orden no tiene un pago de Mercado Pago asociado para reembolso",
          );
        }
        await refundMercadoPagoPayment(paymentId);
        refunded = true;
      } else if (gateway === "openpay") {
        await refundOpenPayCharge(idOrder);
        refunded = true;
      }
      await refundMercadoPagoPayment(paymentId);
      refunded = true;
    } else if (gateway === "openpay") {
      await refundOpenPayCharge(idOrder);
      refunded = true;
    }
  }

  console.info(
    `[admin-cancel] order=${idOrder} customer=${orderUserId} admin=${adminUserId} override=${manualOverride} reason=${cancelReason}`,
  );

  await markOrderCancelledLocally(idOrder, orderUserId, {
    cancelReason,
    manualOverride,
    adminUserId,
  });

  sendCancellationEmailSafe({
    orderId: idOrder,
    cancelReason,
    refunded,
  });

  return {
    idOrder,
    idUser: orderUserId,
    status: "cancelado" as const,
    gateway,
    cancelReason,
    manualOverride,
    refunded,
  };
}
