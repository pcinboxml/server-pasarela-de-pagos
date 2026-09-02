import ApiOpenPay from "../config/openpay";
import { sdkMp } from "../config/mercadopago";
import { prisma } from "../db/prismaClient";
import { Payment, PaymentRefund } from "mercadopago";
import { emitEvent } from "../socket/socket.handler";
import { assertOrderWithinCancellationWindow } from "./orderCancellation.service";
import { assertOrderCancellable, getAdminOrderCancellationStatus } from "./order-cancellation.service";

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
  await prisma.order.update({
    where: { idOrder: Number(idOrder) },
    data: {
      status: "cancelled",
      updatedAt: new Date(),
    },
  });

  await prisma.sales.updateMany({
    where: {
      userId: Number(userId),
      orderId: Number(idOrder),
    },
    data: { status: "cancelled" },
  });

  await prisma.shipments.updateMany({
    where: { orderId: Number(idOrder) },
    data: { status: "cancelado" },
  });

  emitEvent("cancelledCompra", {
    idOrder: Number(idOrder),
    idUser: Number(userId),
    status: "cancelado",
    cancelReason: meta?.cancelReason ?? null,
    manualOverride: meta?.manualOverride === true,
    adminUserId: meta?.adminUserId ?? null,
  });
}

async function refundMercadoPagoPayment(paymentId: string) {
  const payment = new Payment(sdkMp);
  const result = await payment.get({ id: paymentId });

  if (!result) {
    throw new Error("Pago de Mercado Pago no encontrado");
  }

  const refunded = new PaymentRefund(sdkMp);
  const refundedMP = await refunded.create({ payment_id: paymentId });

  if (!refundedMP) {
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
    throw new Error("No se encontró el cargo de OpenPay para reembolsar");
  }

  const transactionId = resp.data[0]?.id;
  if (!transactionId) {
    throw new Error("OpenPay no devolvió un cargo válido para esta orden");
  }

  await ApiOpenPay.post(
    `/${process.env.MERCHANT_ID_OPENPAY}/charges/${transactionId}/refund`,
    {
      description: "Reembolso solicitado por el cliente",
    },
  );
}

export async function executeOrderCancellation(params: {
  idOrder: number;
  userId: number;
}) {
  const { idOrder, userId } = params;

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

  if (gateway === "mercadopago") {
    const paymentId = order.idPayMP?.toString();
    if (!paymentId) {
      throw new Error("La orden no tiene un pago de Mercado Pago asociado");
    }
    await refundMercadoPagoPayment(paymentId);
  } else if (gateway === "openpay") {
    await refundOpenPayCharge(idOrder);
  }

  await markOrderCancelledLocally(idOrder, userId);

  return {
    idOrder,
    idUser: userId,
    status: "cancelado" as const,
    gateway,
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

  if (isPaid) {
    if (gateway === "mercadopago") {
      const paymentId = order.idPayMP?.toString();
      if (!paymentId) {
        throw new Error("La orden no tiene un pago de Mercado Pago asociado");
      }
      await refundMercadoPagoPayment(paymentId);
    } else if (gateway === "openpay") {
      await refundOpenPayCharge(idOrder);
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

  return {
    idOrder,
    idUser: orderUserId,
    status: "cancelado" as const,
    gateway,
    cancelReason,
    manualOverride,
  };
}

/**
 * Si todas las líneas de la orden están en shipStatus `cancelado`,
 * cancela la orden y solicita reembolso según el método de pago
 * (Mercado Pago / OpenPay / manual en sucursal).
 */
export async function maybeCancelOrderWhenAllProductsCancelled(
  orderId: number,
): Promise<{
  cancelled: boolean;
  gateway?: OrderCancellationGateway;
  reason?: string;
  error?: string;
}> {
  const idOrder = Number(orderId);
  if (!Number.isFinite(idOrder) || idOrder <= 0) {
    return { cancelled: false, reason: "invalid_order" };
  }

  const order = await prisma.order.findFirst({
    where: { idOrder },
    include: {
      sales: { select: { idSale: true, shipStatus: true } },
    },
  });

  if (!order) {
    return { cancelled: false, reason: "not_found" };
  }

  try {
    assertOrderWithinCancellationWindow(order);
  } catch (error) {
    return {
      cancelled: false,
      reason: "window_expired",
      error: error instanceof Error ? error.message : "Fuera de plazo de 24 h",
    };
  }

  const orderStatus = String(order.status || "").toLowerCase();
  if (orderStatus === "cancelled" || orderStatus === "refunded") {
    return { cancelled: false, reason: "already_cancelled" };
  }

  const sales = order.sales || [];
  if (!sales.length) {
    return { cancelled: false, reason: "no_sales" };
  }

  const allCancelled = sales.every(
    (sale) =>
      String(sale.shipStatus || "")
        .trim()
        .toLowerCase() === "cancelado",
  );
  if (!allCancelled) {
    return { cancelled: false, reason: "not_all_cancelled" };
  }

  const userId = Number(order.userId);
  if (!Number.isFinite(userId) || userId <= 0) {
    return { cancelled: false, reason: "no_user" };
  }

  const gateway = resolveOrderCancellationGateway(order);
  const isPaid = orderStatus === "paid" || orderStatus === "approved";

  try {
    if (isPaid) {
      if (gateway === "mercadopago") {
        const paymentId = order.idPayMP?.toString();
        if (!paymentId) {
          throw new Error(
            "La orden no tiene un pago de Mercado Pago asociado para reembolso",
          );
        }
        await refundMercadoPagoPayment(paymentId);
      } else if (gateway === "openpay") {
        await refundOpenPayCharge(idOrder);
      }
      // manual (efectivo / transferencia / oxxo): reembolso operativo en sucursal
    }

    await markOrderCancelledLocally(idOrder, userId, {
      cancelReason:
        "Cancelación automática: todos los productos en estatus cancelado",
      manualOverride: true,
    });

    console.info(
      `[auto-cancel] order=${idOrder} gateway=${gateway} paid=${isPaid} sales=${sales.length}`,
    );

    return { cancelled: true, gateway };
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Error al auto-cancelar orden";
    console.error(`[auto-cancel] Falló orden ${idOrder}:`, message);
    return { cancelled: false, reason: "refund_failed", error: message };
  }
}
