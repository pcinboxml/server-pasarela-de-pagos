import { order_status } from "@prisma/client";
import { Payment, PaymentRefund } from "mercadopago";
import { NON_CANCELLABLE_SHIPMENT_STATUSES } from "@pcinbox/core";
import ApiOpenPay from "../config/openpay";
import { sdkMp } from "../config/mercadopago";
import { prisma } from "../db/prismaClient";
import { emitEvent } from "../socket/socket.handler";
import { sendCancellationEmailSafe } from "./cancellation-email.service";

export class OrderCancellationError extends Error {
  statusCode: number;

  constructor(message: string, statusCode = 400) {
    super(message);
    this.statusCode = statusCode;
  }
}

export const ORDER_CANCELLATION_WINDOW_MS = 24 * 60 * 60 * 1000;

export type OrderPaidAtSource = {
  status?: order_status | null;
  updatedAt?: Date | string | null;
};

export function resolveOrderPaidAt(order: OrderPaidAtSource): Date | null {
  if (order.status === "paid" && order.updatedAt) {
    return new Date(order.updatedAt);
  }
  return null;
}

export function assertOrderWithinCancellationWindow(
  order: OrderPaidAtSource,
): void {
  if (!isPaidOrder(order.status)) return;

  const paidAt = resolveOrderPaidAt(order);
  if (!paidAt || Number.isNaN(paidAt.getTime())) return;

  const elapsedMs = Date.now() - paidAt.getTime();
  if (elapsedMs > ORDER_CANCELLATION_WINDOW_MS) {
    throw new OrderCancellationError(
      "Ya no es posible cancelar esta compra. El plazo de cancelación es de 24 horas después del pago.",
      400,
    );
  }
}

export type CancelOrderWithRefundResult = {
  ok: true;
  message: string;
  refunded: boolean;
  idOrder: number;
  userId: number;
};

function isPaidOrder(status: order_status | null | undefined): boolean {
  return status === "paid";
}

function requiresMercadoPagoRefund(order: {
  idPayMP: string | null;
  pay_method: string | null;
  status: order_status | null;
}): boolean {
  if (!isPaidOrder(order.status)) return false;
  return Boolean(order.idPayMP) || order.pay_method === "mercadopago";
}

function requiresOpenPayRefund(order: {
  pay_method: string | null;
  status: order_status | null;
}): boolean {
  if (!isPaidOrder(order.status)) return false;
  return (
    order.pay_method === "tarjeta_de_credito" ||
    order.pay_method === "tarjeta_de_debito"
  );
}

async function refundMercadoPagoPayment(paymentId: string) {
  const payment = new Payment(sdkMp);
  const result = await payment.get({ id: paymentId });

  if (!result?.id) {
    throw new OrderCancellationError("Pago de Mercado Pago no encontrado", 404);
  }

  const status = String(result.status ?? "").toLowerCase();
  if (status === "refunded" || status === "cancelled") {
    return;
  }

  if (status !== "approved") {
    throw new OrderCancellationError(
      `No se puede reembolsar un pago con estado: ${result.status}`,
      400,
    );
  }

  const refunded = new PaymentRefund(sdkMp);
  const refundResult = await refunded.create({ payment_id: paymentId });

  if (!refundResult?.id) {
    throw new OrderCancellationError(
      "No se pudo procesar el reembolso en Mercado Pago",
      400,
    );
  }
}

async function refundOpenPayCharge(idOrder: number) {
  const resp = await ApiOpenPay.get(
    `/${process.env.MERCHANT_ID_OPENPAY}/charges?order_id=${idOrder}`,
  );

  if (resp.status !== 200) {
    throw new OrderCancellationError(
      "No se pudo consultar el cargo en OpenPay",
      400,
    );
  }

  const charges = Array.isArray(resp.data) ? resp.data : [];
  const charge =
    charges.find(
      (item: { status?: string }) =>
        item.status === "completed" || item.status === "in_progress",
    ) ?? charges[0];

  if (!charge?.id) {
    throw new OrderCancellationError(
      "No se encontró un cargo pagado en OpenPay para esta orden",
      404,
    );
  }

  if (charge.status === "refunded" || charge.status === "cancelled") {
    return;
  }

  const refundResp = await ApiOpenPay.post(
    `/${process.env.MERCHANT_ID_OPENPAY}/charges/${charge.id}/refund`,
    { description: "Reembolso solicitado por el cliente" },
  );

  if (refundResp.status < 200 || refundResp.status >= 300) {
    throw new OrderCancellationError(
      "No se pudo procesar el reembolso en OpenPay",
      400,
    );
  }
}

async function markOrderCancelledInDb(idOrder: number, userId: number) {
  await prisma.order.update({
    where: { idOrder },
    data: { status: "cancelled", updatedAt: new Date() },
  });

  await prisma.sales.updateMany({
    where: { userId, orderId: idOrder },
    data: { status: "cancelled" },
  });

  await prisma.shipments.updateMany({
    where: { orderId: idOrder },
    data: { status: "cancelado" },
  });
}

export async function cancelOrderWithRefund(params: {
  idOrder: number;
  userId: number;
}): Promise<CancelOrderWithRefundResult> {
  const { idOrder, userId } = params;

  const order = await prisma.order.findUnique({
    where: { idOrder },
  });

  if (!order) {
    throw new OrderCancellationError(`Orden ${idOrder} no encontrada`, 404);
  }

  if (Number(order.userId) !== Number(userId)) {
    throw new OrderCancellationError(
      "No autorizado para cancelar esta orden",
      403,
    );
  }

  if (order.status === "cancelled" || order.status === "refunded") {
    return {
      ok: true,
      message: "La compra ya estaba cancelada",
      refunded: false,
      idOrder,
      userId,
    };
  }

  const shipments = await prisma.shipments.findMany({
    where: { orderId: idOrder },
    select: { status: true },
  });

  const blockedShipment = shipments.find((shipment) =>
    NON_CANCELLABLE_SHIPMENT_STATUSES.has(
      String(shipment.status ?? "").toLowerCase().trim(),
    ),
  );

  if (blockedShipment) {
    throw new OrderCancellationError(
      "No es posible cancelar ni reembolsar la compra porque el envío ya fue enviado, entregado o está listo para recoger.",
      400,
    );
  }

  assertOrderWithinCancellationWindow(order);

  let refunded = false;

  if (requiresMercadoPagoRefund(order)) {
    const paymentId = order.idPayMP?.toString();
    if (!paymentId) {
      throw new OrderCancellationError(
        "La orden no tiene un pago de Mercado Pago asociado",
        400,
      );
    }
    await refundMercadoPagoPayment(paymentId);
    refunded = true;
  } else if (requiresOpenPayRefund(order)) {
    await refundOpenPayCharge(idOrder);
    refunded = true;
  }

  await markOrderCancelledInDb(idOrder, userId);

  emitEvent("cancelledCompra", {
    idOrder,
    idUser: userId,
    status: "cancelado",
  });

  sendCancellationEmailSafe({
    orderId: idOrder,
    refunded,
  });

  return {
    ok: true,
    message: refunded
      ? "Compra cancelada y reembolso solicitado correctamente"
      : "Compra cancelada correctamente",
    refunded,
    idOrder,
    userId,
  };
}
