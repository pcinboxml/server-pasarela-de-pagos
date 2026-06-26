import {
  CanCancelOrderResult,
  evaluateOrderCancellation,
} from "@pcinbox/core";
import { prisma } from "../db/prismaClient";

async function loadOrderCancellationContextByOrderId(idOrder: number) {
  return prisma.order.findFirst({
    where: {
      idOrder: Number(idOrder),
    },
    include: {
      sales: {
        include: {
          products: true,
        },
      },
      shipments: true,
      techsmart_orders: true,
      purchases: true,
    },
  });
}

async function loadOrderCancellationContext(idOrder: number, userId: number) {
  return prisma.order.findFirst({
    where: {
      idOrder: Number(idOrder),
      userId: Number(userId),
    },
    include: {
      sales: {
        include: {
          products: true,
        },
      },
      shipments: true,
      techsmart_orders: true,
      purchases: true,
    },
  });
}

function buildCancellationEvaluation(order: NonNullable<
  Awaited<ReturnType<typeof loadOrderCancellationContextByOrderId>>
>) {
  return evaluateOrderCancellation({
    orderStatus: order.status,
    orderCreatedAt: order.createdAt,
    orderUpdatedAt: order.updatedAt,
    sales: order.sales,
    shipmentStatuses: order.shipments
      .map((shipment) => shipment.status)
      .filter((status) => status != null)
      .map((status) => String(status)),
    techsmartOrderStatus: order.techsmart_orders?.status ?? null,
    dicotechPurchaseIds: order.purchases.map((purchase) => purchase.purchaseId),
  });
}

export async function getAdminOrderCancellationStatus(
  idOrder: number,
): Promise<(CanCancelOrderResult & { idUser: number | null }) | null> {
  const order = await loadOrderCancellationContextByOrderId(idOrder);

  if (!order) {
    return null;
  }

  return {
    ...buildCancellationEvaluation(order),
    idUser: order.userId != null ? Number(order.userId) : null,
  };
}

export async function getOrderCancellationStatus(
  idOrder: number,
  userId: number,
): Promise<CanCancelOrderResult | null> {
  const order = await loadOrderCancellationContext(idOrder, userId);

  if (!order) {
    return null;
  }

  return buildCancellationEvaluation(order);
}

export async function assertOrderCancellable(idOrder: number, userId: number) {
  const result = await getOrderCancellationStatus(idOrder, userId);

  if (!result) {
    throw new Error(`Orden ${idOrder} no encontrada`);
  }

  if (!result.canCancel) {
    throw new Error(result.reason || "No es posible cancelar la compra");
  }
}
