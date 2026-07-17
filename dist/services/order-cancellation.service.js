"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.getAdminOrderCancellationStatus = getAdminOrderCancellationStatus;
exports.getOrderCancellationStatus = getOrderCancellationStatus;
exports.assertOrderCancellable = assertOrderCancellable;
const core_1 = require("@pcinbox/core");
const prismaClient_1 = require("../db/prismaClient");
async function loadOrderCancellationContextByOrderId(idOrder) {
    return prismaClient_1.prisma.order.findFirst({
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
async function loadOrderCancellationContext(idOrder, userId) {
    return prismaClient_1.prisma.order.findFirst({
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
function buildCancellationEvaluation(order) {
    return (0, core_1.evaluateOrderCancellation)({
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
async function getAdminOrderCancellationStatus(idOrder) {
    const order = await loadOrderCancellationContextByOrderId(idOrder);
    if (!order) {
        return null;
    }
    return {
        ...buildCancellationEvaluation(order),
        idUser: order.userId != null ? Number(order.userId) : null,
    };
}
async function getOrderCancellationStatus(idOrder, userId) {
    const order = await loadOrderCancellationContext(idOrder, userId);
    if (!order) {
        return null;
    }
    return buildCancellationEvaluation(order);
}
async function assertOrderCancellable(idOrder, userId) {
    const result = await getOrderCancellationStatus(idOrder, userId);
    if (!result) {
        throw new Error(`Orden ${idOrder} no encontrada`);
    }
    if (!result.canCancel) {
        throw new Error(result.reason || "No es posible cancelar la compra");
    }
}
//# sourceMappingURL=order-cancellation.service.js.map