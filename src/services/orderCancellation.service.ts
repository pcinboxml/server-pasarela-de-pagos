import { order_status } from "@prisma/client";
import { Payment, PaymentRefund } from "mercadopago";
import {
  getOrderPaidReferenceDate,
  NON_CANCELLABLE_SHIPMENT_STATUSES,
} from "@pcinbox/core";
import ApiOpenPay from "../config/openpay";
import { sdkMp } from "../config/mercadopago";
import { prisma } from "../db/prismaClient";
import { emitEvent } from "../socket/socket.handler";
import { sendCancellationEmailSafe } from "./cancellation-email.service";
import { getBusinessAwareDeadline } from "../utils/mexicoBusinessDays";

export class OrderCancellationError extends Error {
  statusCode: number;

  constructor(message: string, statusCode = 400) {
    super(message);
    this.statusCode = statusCode;
  }
}

export const ORDER_CANCELLATION_WINDOW_MS = 24 * 60 * 60 * 1000;

export const ORDER_CANCELLATION_WINDOW_EXPIRED_MESSAGE =
  "Ya no es posible cancelar esta compra. El plazo es de 24 horas después del pago; si vence en fin de semana o día festivo nacional de descanso obligatorio, se extiende al siguiente día hábil.";

function isWithinOrderCancellationWindow(
  paidAt: Date,
  now: Date = new Date(),
): boolean {
  const deadline = getBusinessAwareDeadline(
    paidAt,
    ORDER_CANCELLATION_WINDOW_MS,
  );
  return now.getTime() <= deadline.getTime();
}

export type OrderPaidAtSource = {
  status?: order_status | string | null;
  createdAt?: Date | string | null;
  updatedAt?: Date | string | null;
};

export function resolveOrderPaidAt(order: OrderPaidAtSource): Date | null {
  const status = String(order.status || "").toLowerCase();
  const createdAt = order.createdAt ? new Date(order.createdAt) : null;
  const updatedAt = order.updatedAt ? new Date(order.updatedAt) : null;

  const fromCore = getOrderPaidReferenceDate(
    createdAt && !Number.isNaN(createdAt.getTime()) ? createdAt : null,
    updatedAt && !Number.isNaN(updatedAt.getTime()) ? updatedAt : null,
    status || null,
  );
  if (fromCore && !Number.isNaN(fromCore.getTime())) return fromCore;

  if (createdAt && !Number.isNaN(createdAt.getTime())) return createdAt;
  return null;
}

export function assertOrderWithinCancellationWindow(
  order: OrderPaidAtSource,
): void {
  const status = String(order.status || "").toLowerCase();
  if (status !== "paid" && status !== "approved") return;

  const paidAt = resolveOrderPaidAt(order);
  if (!paidAt || Number.isNaN(paidAt.getTime())) return;

  if (!isWithinOrderCancellationWindow(paidAt)) {
    throw new OrderCancellationError(
      ORDER_CANCELLATION_WINDOW_EXPIRED_MESSAGE,
      400,
    );
  }
}

/** Bloquea setear shipStatus=cancelado fuera de las 24 h post compra confirmada. */
export async function assertCanCancelShipStatusForOrder(
  orderId: number,
): Promise<void> {
  const order = await prisma.order.findFirst({
    where: { idOrder: Number(orderId) },
    select: {
      status: true,
      createdAt: true,
      updatedAt: true,
    },
  });

  if (!order) {
    throw new OrderCancellationError(`Orden ${orderId} no encontrada`, 404);
  }

  const status = String(order.status || "").toLowerCase();
  if (status === "cancelled" || status === "refunded") {
    throw new OrderCancellationError(
      "Esta compra ya fue cancelada o reembolsada.",
      409,
    );
  }

  assertOrderWithinCancellationWindow(order);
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
    data: {
      status: "cancelled",
      shipStatus: "cancelado",
      statusChangedAt: new Date(),
    },
  });

  await prisma.shipments.updateMany({
    where: { orderId: idOrder },
    data: {
      status: "cancelado",
      lastUpdated: new Date(),
      statusChangedAt: new Date(),
    },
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
