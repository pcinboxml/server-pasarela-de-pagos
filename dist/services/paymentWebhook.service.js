"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.mapOpenPayTransactionToOrderStatus = mapOpenPayTransactionToOrderStatus;
exports.mapMercadoPagoStatusToOrderStatus = mapMercadoPagoStatusToOrderStatus;
exports.isMercadoPagoWebhookActionable = isMercadoPagoWebhookActionable;
exports.processPaymentWebhook = processPaymentWebhook;
exports.emitPaymentWebhookSideEffects = emitPaymentWebhookSideEffects;
const prismaClient_1 = require("../db/prismaClient");
const socket_handler_1 = require("../socket/socket.handler");
const paymentFulfillment_service_1 = require("./paymentFulfillment.service");
const trackingNumber_service_1 = require("./trackingNumber.service");
const webhookRetry_util_1 = require("../utils/webhookRetry.util");
const AMOUNT_TOLERANCE = 0.05;
function mapOpenPayTransactionToOrderStatus(eventType, transactionStatus) {
    if (eventType === "charge.succeeded" && transactionStatus === "completed") {
        return "paid";
    }
    if (eventType === "charge.failed" ||
        eventType === "charge.rejected" ||
        transactionStatus === "failed" ||
        transactionStatus === "rejected") {
        return "rejected";
    }
    if (eventType === "charge.cancelled" ||
        transactionStatus === "cancelled") {
        return "cancelled";
    }
    if (eventType === "charge.refunded" || transactionStatus === "refunded") {
        return "refunded";
    }
    if (eventType === "charge.charged_back" ||
        transactionStatus === "charged_back") {
        return "charged_back";
    }
    if (["in_progress", "charge_pending", "pending"].includes(transactionStatus)) {
        return "payment_pending";
    }
    return null;
}
function mapMercadoPagoStatusToOrderStatus(status) {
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
function isMercadoPagoWebhookActionable(status) {
    return mapMercadoPagoStatusToOrderStatus(status) != null;
}
function resolveSaleStatus(orderStatus) {
    if (orderStatus === "paid")
        return "paid";
    if (orderStatus === "cancelled" || orderStatus === "refunded") {
        return "cancelled";
    }
    if (orderStatus === "payment_pending")
        return "pending";
    return "failed";
}
function resolveShipmentStatus(orderStatus) {
    if (orderStatus === "paid")
        return "procesando";
    if (orderStatus === "cancelled" ||
        orderStatus === "rejected" ||
        orderStatus === "refunded" ||
        orderStatus === "charged_back") {
        return "cancelado";
    }
    return null;
}
function isSuccessfulPayment(orderStatus) {
    return orderStatus === "paid";
}
function isIdempotentWebhookTransition(currentStatus, incomingStatus) {
    if (!currentStatus)
        return false;
    if (currentStatus === incomingStatus)
        return true;
    if (currentStatus === "paid" && incomingStatus === "paid")
        return true;
    if (currentStatus === "cancelled" && incomingStatus === "refunded") {
        return true;
    }
    if (currentStatus === "refunded" && incomingStatus === "refunded") {
        return true;
    }
    return false;
}
function amountsMatch(paidAmount, expectedAmount) {
    if (paidAmount == null || expectedAmount == null)
        return true;
    const expected = Math.round(Number(expectedAmount) * 100) / 100;
    if (!Number.isFinite(expected))
        return true;
    return Math.abs(paidAmount - expected) <= AMOUNT_TOLERANCE;
}
function emptyResult(input, partial) {
    return {
        processed: false,
        skipped: true,
        orderId: input.orderId,
        stockUpdates: [],
        notifyClient: false,
        ...partial,
    };
}
async function fulfillSuccessfulPayment(tx, orderId, userId) {
    await (0, paymentFulfillment_service_1.linkSalesToShipments)(tx, orderId);
    let sales = await (0, paymentFulfillment_service_1.loadOrderSalesWithShipments)(tx, orderId);
    if (sales.length === 0)
        return [];
    const storeIdByProduct = await (0, paymentFulfillment_service_1.syncShipmentStoreIdsForOrder)(tx, orderId, userId, sales);
    sales = await (0, paymentFulfillment_service_1.loadOrderSalesWithShipments)(tx, orderId);
    // Debe ejecutarse ANTES de marcar sales como "paid" en processPaymentWebhook.
    const salesPendingFulfillment = sales.filter((sale) => sale.status !== "paid");
    if (salesPendingFulfillment.length === 0) {
        await (0, paymentFulfillment_service_1.clearCartItemsForOrder)(tx, userId, sales);
        return [];
    }
    const stockUpdates = await (0, paymentFulfillment_service_1.decrementProductStockForSales)(tx, salesPendingFulfillment);
    await (0, paymentFulfillment_service_1.decrementBranchStockForSales)(tx, sales, storeIdByProduct);
    await (0, paymentFulfillment_service_1.clearCartItemsForOrder)(tx, userId, sales);
    return stockUpdates;
}
async function processPaymentWebhook(input) {
    try {
        const order = await prismaClient_1.prisma.order.findFirst({
            where: { idOrder: input.orderId },
        });
        if (!order) {
            return emptyResult(input, { reason: "order_not_found" });
        }
        const userId = Number(order.userId);
        if (input.userId != null &&
            !Number.isNaN(input.userId) &&
            userId !== input.userId) {
            console.error("[webhook] userId no coincide con la orden", {
                orderId: input.orderId,
                expected: userId,
                received: input.userId,
                provider: input.provider,
            });
            return emptyResult(input, { reason: "user_mismatch", userId });
        }
        if ((order.status === "refunded" || order.status === "cancelled") &&
            input.orderStatus !== "refunded") {
            return emptyResult(input, {
                reason: "order_closed",
                userId,
                statusPay: order.status,
            });
        }
        if (order.status === "cancelled" &&
            input.orderStatus === "refunded") {
            await prismaClient_1.prisma.order.update({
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
        if (order.status === "refunded" &&
            input.orderStatus === "refunded") {
            return emptyResult(input, {
                reason: "already_refunded",
                userId,
                statusPay: "refunded",
            });
        }
        if (isSuccessfulPayment(input.orderStatus) &&
            !amountsMatch(input.paidAmount, order.totalAmount)) {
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
        let stockUpdates = [];
        let didUpdate = false;
        if (orderWasAlreadyPaid &&
            isSuccessfulPayment(input.orderStatus)) {
            stockUpdates = await prismaClient_1.prisma.$transaction(async (tx) => {
                await tx.sales.updateMany({
                    where: { orderId: input.orderId, status: { not: "paid" } },
                    data: { status: "paid" },
                });
                await tx.shipments.updateMany({
                    where: { orderId: input.orderId },
                    data: { status: "procesando" },
                });
                await (0, trackingNumber_service_1.assignCourierTrackingNumbersForOrder)(input.orderId, tx);
                return fulfillSuccessfulPayment(tx, input.orderId, order.userId);
            }, { maxWait: 10000, timeout: 30000 });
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
            };
        }
        await prismaClient_1.prisma.$transaction(async (tx) => {
            const orderUpdateWhere = input.orderStatus === "paid"
                ? { idOrder: input.orderId, status: { not: "paid" } }
                : input.orderStatus === "refunded"
                    ? {
                        idOrder: input.orderId,
                        status: { not: "refunded" },
                    }
                    : {
                        idOrder: input.orderId,
                        status: {
                            notIn: ["refunded", "cancelled"],
                        },
                    };
            const orderData = {
                pay_method: input.payMethod,
                status: input.orderStatus,
                updatedAt: input.updatedAt ?? new Date(),
            };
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
                if (isIdempotentWebhookTransition(current?.status, input.orderStatus) &&
                    (!current?.pay_method || current.pay_method === input.payMethod)) {
                    return;
                }
                throw new Error(`Estado incompatible orden ${input.orderId}: ${current?.status} -> ${input.orderStatus}`);
            }
            didUpdate = true;
            const sales = await (0, paymentFulfillment_service_1.loadOrderSalesWithShipments)(tx, input.orderId);
            if (sales.length === 0)
                return;
            if (isSuccessfulPayment(input.orderStatus)) {
                try {
                    stockUpdates = await fulfillSuccessfulPayment(tx, input.orderId, order.userId);
                }
                catch (e) {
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
                    data: { status: shipmentStatus },
                });
            }
            if (saleStatus === "paid") {
                await (0, trackingNumber_service_1.assignCourierTrackingNumbersForOrder)(input.orderId, tx);
            }
        }, { maxWait: 10000, timeout: 30000 });
        if (!didUpdate) {
            return emptyResult(input, {
                reason: "no_changes",
                userId,
                statusPay: order.status,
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
        };
    }
    catch (error) {
        console.error("[webhook] Error procesando pago", {
            orderId: input.orderId,
            provider: input.provider,
            error,
        });
        if ((0, webhookRetry_util_1.isRetryableWebhookError)(error)) {
            throw error instanceof webhookRetry_util_1.WebhookRetryableError
                ? error
                : new webhookRetry_util_1.WebhookRetryableError(error instanceof Error ? error.message : "Webhook processing failed", { cause: error });
        }
        return emptyResult(input, { reason: "internal_error" });
    }
}
const post_payment_dispatch_service_1 = require("./post-payment-dispatch.service");
const purchase_confirmation_email_service_1 = require("./purchase-confirmation-email.service");
function emitPaymentWebhookSideEffects(result) {
    if (!result.processed || !result.notifyClient || !result.userId)
        return;
    if (result.statusPay === "paid") {
        (0, post_payment_dispatch_service_1.dispatchPostPaymentOrder)({
            orderId: result.orderId,
            gateway: result.payMethod || "mercadopago",
        }).catch((err) => console.error("[webhook] Error procesando post-pago:", err));
        if (result.purchaseEmailEligible) {
            void (0, purchase_confirmation_email_service_1.sendPurchaseConfirmationEmail)(result.orderId).catch((err) => console.error(`[webhook] Error enviando correo de compra (orden ${result.orderId}):`, err));
        }
    }
    (0, socket_handler_1.emitEvent)("updateOrder", {
        idUser: result.userId,
        idOrder: result.orderId,
        method_pay: result.payMethod,
        totalAmount: result.totalAmount,
        statusPay: result.statusPay,
        statusShip: result.statusShip ?? "procesando",
    });
    if (result.statusPay === "paid" && result.payMethod === "oxxo") {
        (0, socket_handler_1.emitEvent)("paidOxxo", {
            idUser: result.userId,
            idOrder: result.orderId,
        });
    }
    if (result.stockUpdates.length > 0) {
        (0, socket_handler_1.emitEvent)("updatedStock", result.stockUpdates);
    }
    if (result.statusPay === "paid") {
        (0, socket_handler_1.emitToEvent)(`user-${result.userId}`, "removeStorageProgressPay2", true);
    }
}
//# sourceMappingURL=paymentWebhook.service.js.map