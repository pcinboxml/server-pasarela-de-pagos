import {
  order_pay_method,
  order_status,
  sales_status,
  shipments_status,
} from "@prisma/client";
import { prisma } from "../db/prismaClient";
import { emitEvent, emitToEvent } from "../socket/socket.handler";
import {
  clearCartItemsForOrder,
  decrementBranchStockForSales,
  decrementProductStockForSales,
  linkSalesToShipments,
  loadOrderSalesWithShipments,
  syncShipmentStoreIdsForOrder,
} from "./paymentFulfillment.service";
import { assignCourierTrackingNumbersForOrder } from "./trackingNumber.service";
import {
  WebhookRetryableError,
  isRetryableWebhookError,
} from "../utils/webhookRetry.util";
import { extractCardLast4 } from "../templates/emailTheme";

const AMOUNT_TOLERANCE = 0.05;

function normalizeCardLast4(value?: string | null): string | null {
  return extractCardLast4(value);
}

export type PaymentWebhookProvider = "openpay" | "mercadopago";

export type PaymentWebhookInput = {
  provider: PaymentWebhookProvider;
  orderId: number;
  userId?: number | undefined;
  payMethod: order_pay_method;
  orderStatus: order_status;
  externalPaymentId?: string | undefined;
  paymentPlan?: number | null | undefined;
  updatedAt?: Date | string | undefined;
  paidAmount?: number | undefined;
  /** Reconciliación manual: no bloquear por diferencia de centavos. */
  skipAmountCheck?: boolean;
  /** Últimos 4 dígitos de tarjeta (OpenPay / MP) para correo y UI. */
  cardLast4?: string | null;
};

export type PaymentWebhookResult = {
  processed: boolean;
  skipped: boolean;
  reason?: string;
  orderId: number;
  userId?: number;
  payMethod?: order_pay_method;
  totalAmount?: number | null;
  statusPay?: order_status;
  statusShip?: shipments_status;
  stockUpdates: Array<{ idProduct: number; stock: number }>;
  notifyClient: boolean;
  /** true solo en la primera transición a paid (evita reenvíos en retries). */
  purchaseEmailEligible?: boolean;
  cardLast4?: string | null;
};

export function mapOpenPayTransactionToOrderStatus(
  eventType: string,
  transactionStatus: string,
): order_status | null {
  const type = String(eventType || "").trim().toLowerCase();
  const status = String(transactionStatus || "").trim().toLowerCase();

  if (
    (type === "charge.succeeded" || type === "reconcile") &&
    (status === "completed" || status === "succeeded")
  ) {
    return "paid";
  }
  // Cargo ya completed en API (sin evento): tratar como pagado.
  if (status === "completed" && (!type || type === "charge.succeeded" || type === "reconcile")) {
    return "paid";
  }
  if (
    type === "charge.failed" ||
    type === "charge.rejected" ||
    status === "failed" ||
    status === "rejected"
  ) {
    return "rejected";
  }
  if (type === "charge.cancelled" || status === "cancelled") {
    return "cancelled";
  }
  if (type === "charge.refunded" || status === "refunded") {
    return "refunded";
  }
  if (type === "charge.charged_back" || status === "charged_back") {
    return "charged_back";
  }
  if (["in_progress", "charge_pending", "pending"].includes(status)) {
    return "payment_pending";
  }
  return null;
}

export function mapMercadoPagoStatusToOrderStatus(
  status: string | undefined,
): order_status | null {
  switch (status) {
    case "approved":
    case "paid":
      return "paid";
    case "rejected":
      return "rejected";
    case "cancelled":
      return "cancelled";
    case "refunded":
      return "refunded";
    case "charged_back":
      return "charged_back";
    case "pending":
    case "in_process":
    case "in_mediation":
      return "payment_pending";
    default:
      return null;
  }
}

export function isMercadoPagoWebhookActionable(
  status: string | undefined,
): boolean {
  return mapMercadoPagoStatusToOrderStatus(status) != null;
}

function resolveSaleStatus(orderStatus: order_status): sales_status {
  if (orderStatus === "paid") return "paid";
  if (orderStatus === "cancelled" || orderStatus === "refunded") {
    return "cancelled";
  }
  if (orderStatus === "payment_pending") return "pending";
  return "failed";
}

function resolveShipmentStatus(
  orderStatus: order_status,
): shipments_status | null {
  if (orderStatus === "paid") return "procesando";
  if (
    orderStatus === "cancelled" ||
    orderStatus === "rejected" ||
    orderStatus === "refunded" ||
    orderStatus === "charged_back"
  ) {
    return "cancelado";
  }
  return null;
}

function isSuccessfulPayment(orderStatus: order_status): boolean {
  return orderStatus === "paid";
}

function isIdempotentWebhookTransition(
  currentStatus: order_status | null | undefined,
  incomingStatus: order_status,
): boolean {
  if (!currentStatus) return false;
  if (currentStatus === incomingStatus) return true;
  if (currentStatus === "paid" && incomingStatus === "paid") return true;
  if (currentStatus === "cancelled" && incomingStatus === "refunded") {
    return true;
  }
  if (currentStatus === "refunded" && incomingStatus === "refunded") {
    return true;
  }
  return false;
}

function amountsMatch(
  paidAmount: number | undefined,
  expectedAmount: unknown,
): boolean {
  if (paidAmount == null || expectedAmount == null) return true;
  const expected = Math.round(Number(expectedAmount) * 100) / 100;
  if (!Number.isFinite(expected)) return true;
  return Math.abs(paidAmount - expected) <= AMOUNT_TOLERANCE;
}

function emptyResult(
  input: PaymentWebhookInput,
  partial: Partial<PaymentWebhookResult>,
): PaymentWebhookResult {
  return {
    processed: false,
    skipped: true,
    orderId: input.orderId,
    stockUpdates: [],
    notifyClient: false,
    ...partial,
  };
}

async function fulfillSuccessfulPayment(
  tx: any,
  orderId: number,
  userId: bigint | number,
): Promise<Array<{ idProduct: number; stock: number }>> {
  await linkSalesToShipments(tx, orderId);

  let sales = await loadOrderSalesWithShipments(tx, orderId);
  if (sales.length === 0) return [];

  const storeIdByProduct = await syncShipmentStoreIdsForOrder(
    tx,
    orderId,
    userId,
    sales,
  );

  sales = await loadOrderSalesWithShipments(tx, orderId);

  // Debe ejecutarse ANTES de marcar sales como "paid" en processPaymentWebhook.
  const salesPendingFulfillment = sales.filter(
    (sale: any) => sale.status !== "paid",
  );

  if (salesPendingFulfillment.length === 0) {
    await clearCartItemsForOrder(tx, userId, sales);
    return [];
  }

  const stockUpdates = await decrementProductStockForSales(
    tx,
    salesPendingFulfillment,
    { orderId, userId: Number(userId) },
  );
  await decrementBranchStockForSales(tx, sales, storeIdByProduct, {
    orderId,
    userId: Number(userId),
  });
  await clearCartItemsForOrder(tx, userId, sales);

  return stockUpdates;
}

export async function processPaymentWebhook(
  input: PaymentWebhookInput,
): Promise<PaymentWebhookResult> {
  try {
    const order = await prisma.order.findFirst({
      where: { idOrder: input.orderId },
    });

    if (!order) {
      return emptyResult(input, { reason: "order_not_found" });
    }

    const userId = Number(order.userId);

    if (
      input.userId != null &&
      !Number.isNaN(input.userId) &&
      userId !== input.userId
    ) {
      console.error("[webhook] userId no coincide con la orden", {
        orderId: input.orderId,
        expected: userId,
        received: input.userId,
        provider: input.provider,
      });
      return emptyResult(input, { reason: "user_mismatch", userId });
    }

    if (
      (order.status === "refunded" || order.status === "cancelled") &&
      input.orderStatus !== "refunded"
    ) {
      return emptyResult(input, {
        reason: "order_closed",
        userId,
        statusPay: order.status,
      });
    }

    if (
      order.status === "cancelled" &&
      input.orderStatus === "refunded"
    ) {
      await prisma.order.update({
        where: { idOrder: input.orderId },
        data: {
          status: "refunded",
          updatedAt: input.updatedAt ?? new Date(),
        },
      });

      return {
        processed: true,
        skipped: false,
        reason: "refund_confirmed_after_cancel",
        orderId: input.orderId,
        userId,
        payMethod: input.payMethod,
        totalAmount: Number(order.totalAmount),
        statusPay: "refunded",
        statusShip: "cancelado",
        stockUpdates: [],
        notifyClient: false,
      };
    }

    if (
      order.status === "refunded" &&
      input.orderStatus === "refunded"
    ) {
      return emptyResult(input, {
        reason: "already_refunded",
        userId,
        statusPay: "refunded",
      });
    }

    if (
      isSuccessfulPayment(input.orderStatus) &&
      !input.skipAmountCheck &&
      !amountsMatch(input.paidAmount, order.totalAmount)
    ) {
      console.error("[webhook] Monto pagado no coincide con la orden", {
        orderId: input.orderId,
        paidAmount: input.paidAmount,
        expected: order.totalAmount,
        provider: input.provider,
      });
      return emptyResult(input, { reason: "amount_mismatch", userId });
    }

    let saleStatus = resolveSaleStatus(input.orderStatus);
    let shipmentStatus = resolveShipmentStatus(input.orderStatus);
    const orderWasAlreadyPaid = order.status === "paid";
    let stockUpdates: Array<{ idProduct: number; stock: number }> = [];
    let didUpdate = false;

    if (
      orderWasAlreadyPaid &&
      isSuccessfulPayment(input.orderStatus)
    ) {
      const cardLast4 = normalizeCardLast4(input.cardLast4);
      stockUpdates = await prisma.$transaction(
        async (tx) => {
          if (cardLast4) {
            await tx.order.updateMany({
              where: {
                idOrder: input.orderId,
                OR: [{ cardLast4: null }, { cardLast4: "" }],
              },
              data: { cardLast4 },
            });
          }

          await tx.sales.updateMany({
            where: { orderId: input.orderId, status: { not: "paid" } },
            data: { status: "paid" },
          });

          await tx.shipments.updateMany({
            where: { orderId: input.orderId },
            data: {
              status: "procesando",
              lastUpdated: new Date(),
              statusChangedAt: new Date(),
            },
          });

          await assignCourierTrackingNumbersForOrder(input.orderId, tx);

          return fulfillSuccessfulPayment(tx, input.orderId, order.userId);
        },
        { maxWait: 10000, timeout: 30000 },
      );

      return {
        processed: true,
        skipped: false,
        orderId: input.orderId,
        userId,
        payMethod: input.payMethod,
        totalAmount: Number(order.totalAmount),
        statusPay: "paid",
        statusShip: "procesando",
        stockUpdates,
        notifyClient: true,
        purchaseEmailEligible: false,
        cardLast4,
      };
    }

    await prisma.$transaction(
      async (tx) => {
        const orderUpdateWhere =
          input.orderStatus === "paid"
            ? { idOrder: input.orderId, status: { not: "paid" as const } }
            : input.orderStatus === "refunded"
              ? {
                  idOrder: input.orderId,
                  status: { not: "refunded" as const },
                }
              : {
                  idOrder: input.orderId,
                  status: {
                    notIn: ["refunded" as const, "cancelled" as const],
                  },
                };

        const orderData: Record<string, unknown> = {
          pay_method: input.payMethod,
          status: input.orderStatus,
          updatedAt: input.updatedAt ?? new Date(),
        };

        const cardLast4 = normalizeCardLast4(input.cardLast4);
        if (cardLast4) {
          orderData.cardLast4 = cardLast4;
        }

        if (input.paymentPlan != null) {
          orderData.payment_plan = input.paymentPlan;
        }

        if (input.externalPaymentId && input.provider === "mercadopago") {
          orderData.idPayMP = input.externalPaymentId;
        }

        const updatedOrder = await tx.order.updateMany({
          where: orderUpdateWhere,
          data: orderData,
        });

        if (updatedOrder.count === 0) {
          const current = await tx.order.findFirst({
            where: { idOrder: input.orderId },
          });
          if (
            isIdempotentWebhookTransition(
              current?.status,
              input.orderStatus,
            ) &&
            (!current?.pay_method || current.pay_method === input.payMethod)
          ) {
            return;
          }
          throw new Error(
            `Estado incompatible orden ${input.orderId}: ${current?.status} -> ${input.orderStatus}`,
          );
        }

        didUpdate = true;

        const sales = await loadOrderSalesWithShipments(tx, input.orderId);
        if (sales.length === 0) return;

        if (isSuccessfulPayment(input.orderStatus)) {
          try {
            stockUpdates = await fulfillSuccessfulPayment(
              tx,
              input.orderId,
              order.userId,
            );
          } catch (e: any) {
            console.error(`[webhook] Falla evitada: Falta de stock detectada POST-PAGO para la orden ${input.orderId}. El pago sí se guardará pero la orden no podrá ser enviada.`, e);
            shipmentStatus = "cancelado";
            saleStatus = "pending"; // Se queda como pendiente de cumplimiento para que el admin lo resuelva
          }
        }

        await tx.sales.updateMany({
          where: { orderId: input.orderId },
          data: { status: saleStatus },
        });

        if (shipmentStatus) {
          await tx.shipments.updateMany({
            where: { orderId: input.orderId },
            data: {
              status: shipmentStatus,
              lastUpdated: new Date(),
              statusChangedAt: new Date(),
            },
          });
        }

        if (saleStatus === "paid") {
          await assignCourierTrackingNumbersForOrder(input.orderId, tx);
        }
      },
      { maxWait: 10000, timeout: 30000 },
    );

    if (!didUpdate) {
      return emptyResult(input, {
        reason: "no_changes",
        userId,
        statusPay: order.status as order_status,
      });
    }

    return {
      processed: true,
      skipped: false,
      orderId: input.orderId,
      userId,
      payMethod: input.payMethod,
      totalAmount: Number(order.totalAmount),
      statusPay: input.orderStatus,
      statusShip: shipmentStatus ?? "procesando",
      stockUpdates,
      notifyClient: true,
      purchaseEmailEligible: input.orderStatus === "paid",
      cardLast4: normalizeCardLast4(input.cardLast4),
    };
  } catch (error) {
    console.error("[webhook] Error procesando pago", {
      orderId: input.orderId,
      provider: input.provider,
      error,
    });

    if (isRetryableWebhookError(error)) {
      throw error instanceof WebhookRetryableError
        ? error
        : new WebhookRetryableError(
            error instanceof Error ? error.message : "Webhook processing failed",
            { cause: error },
          );
    }

    return emptyResult(input, { reason: "internal_error" });
  }
}

import { dispatchPostPaymentOrder } from "./post-payment-dispatch.service";
import { sendPurchaseConfirmationEmail } from "./purchase-confirmation-email.service";
import { notifyDeliveryStatusEmailFireAndForget } from "./delivery-status-email.service";
import { notifyPaymentPendingEmailFireAndForget } from "./payment-pending-email.service";
import { isDeliveryEmailAutoEnabled } from "../utils/delivery-email-auto.util";
import { publishCatalogInvalidation } from "../infra/redis/catalog-invalidate.pubsub";

export function emitPaymentWebhookSideEffects(
  result: PaymentWebhookResult,
): void {
  if (!result.processed || !result.notifyClient || !result.userId) return;

  if (result.statusPay === "paid") {
    dispatchPostPaymentOrder({
      orderId: result.orderId,
      gateway: (result.payMethod as any) || "mercadopago",
    }).catch((err) =>
      console.error("[webhook] Error procesando post-pago:", err),
    );

    if (result.purchaseEmailEligible) {
      void sendPurchaseConfirmationEmail(result.orderId, {
        cardLast4: result.cardLast4 ?? null,
      }).catch((err) =>
        console.error(
          `[webhook] Error enviando correo de compra (orden ${result.orderId}):`,
          err,
        ),
      );
      notifyPaymentPendingEmailFireAndForget(result.orderId);
      if (isDeliveryEmailAutoEnabled()) {
        notifyDeliveryStatusEmailFireAndForget({
          orderId: result.orderId,
          status: "procesando",
        });
      }
    }
  }

  emitEvent("updateOrder", {
    idUser: result.userId,
    idOrder: result.orderId,
    method_pay: result.payMethod,
    totalAmount: result.totalAmount,
    statusPay: result.statusPay,
    statusShip: result.statusShip ?? "procesando",
  });

  if (result.statusPay === "paid" && result.payMethod === "oxxo") {
    emitEvent("paidOxxo", {
      idUser: result.userId,
      idOrder: result.orderId,
    });
  }

  if (result.stockUpdates.length > 0) {
    emitEvent("updatedStock", result.stockUpdates);
    // Stock cambió en BD → invalidar caché de catálogo en server-proveedores
    void publishCatalogInvalidation({
      source: "pasarela",
      reason: "stock-update",
    });
  }

  if (result.statusPay === "paid") {
    emitToEvent(`user-${result.userId}`, "removeStorageProgressPay2", true);
  }
}
