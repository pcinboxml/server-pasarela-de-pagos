"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.ORDER_CANCELLATION_WINDOW_MS = exports.OrderCancellationError = void 0;
exports.resolveOrderPaidAt = resolveOrderPaidAt;
exports.assertOrderWithinCancellationWindow = assertOrderWithinCancellationWindow;
exports.cancelOrderWithRefund = cancelOrderWithRefund;
const mercadopago_1 = require("mercadopago");
const core_1 = require("@pcinbox/core");
const openpay_1 = __importDefault(require("../config/openpay"));
const mercadopago_2 = require("../config/mercadopago");
const prismaClient_1 = require("../db/prismaClient");
const socket_handler_1 = require("../socket/socket.handler");
class OrderCancellationError extends Error {
    statusCode;
    constructor(message, statusCode = 400) {
        super(message);
        this.statusCode = statusCode;
    }
}
exports.OrderCancellationError = OrderCancellationError;
exports.ORDER_CANCELLATION_WINDOW_MS = 24 * 60 * 60 * 1000;
function resolveOrderPaidAt(order) {
    if (order.status === "paid" && order.updatedAt) {
        return new Date(order.updatedAt);
    }
    return null;
}
function assertOrderWithinCancellationWindow(order) {
    if (!isPaidOrder(order.status))
        return;
    const paidAt = resolveOrderPaidAt(order);
    if (!paidAt || Number.isNaN(paidAt.getTime()))
        return;
    const elapsedMs = Date.now() - paidAt.getTime();
    if (elapsedMs > exports.ORDER_CANCELLATION_WINDOW_MS) {
        throw new OrderCancellationError("Ya no es posible cancelar esta compra. El plazo de cancelación es de 24 horas después del pago.", 400);
    }
}
function isPaidOrder(status) {
    return status === "paid";
}
function requiresMercadoPagoRefund(order) {
    if (!isPaidOrder(order.status))
        return false;
    return Boolean(order.idPayMP) || order.pay_method === "mercadopago";
}
function requiresOpenPayRefund(order) {
    if (!isPaidOrder(order.status))
        return false;
    return (order.pay_method === "tarjeta_de_credito" ||
        order.pay_method === "tarjeta_de_debito");
}
async function refundMercadoPagoPayment(paymentId) {
    const payment = new mercadopago_1.Payment(mercadopago_2.sdkMp);
    const result = await payment.get({ id: paymentId });
    if (!result?.id) {
        throw new OrderCancellationError("Pago de Mercado Pago no encontrado", 404);
    }
    const status = String(result.status ?? "").toLowerCase();
    if (status === "refunded" || status === "cancelled") {
        return;
    }
    if (status !== "approved") {
        throw new OrderCancellationError(`No se puede reembolsar un pago con estado: ${result.status}`, 400);
    }
    const refunded = new mercadopago_1.PaymentRefund(mercadopago_2.sdkMp);
    const refundResult = await refunded.create({ payment_id: paymentId });
    if (!refundResult?.id) {
        throw new OrderCancellationError("No se pudo procesar el reembolso en Mercado Pago", 400);
    }
}
async function refundOpenPayCharge(idOrder) {
    const resp = await openpay_1.default.get(`/${process.env.MERCHANT_ID_OPENPAY}/charges?order_id=${idOrder}`);
    if (resp.status !== 200) {
        throw new OrderCancellationError("No se pudo consultar el cargo en OpenPay", 400);
    }
    const charges = Array.isArray(resp.data) ? resp.data : [];
    const charge = charges.find((item) => item.status === "completed" || item.status === "in_progress") ?? charges[0];
    if (!charge?.id) {
        throw new OrderCancellationError("No se encontró un cargo pagado en OpenPay para esta orden", 404);
    }
    if (charge.status === "refunded" || charge.status === "cancelled") {
        return;
    }
    const refundResp = await openpay_1.default.post(`/${process.env.MERCHANT_ID_OPENPAY}/charges/${charge.id}/refund`, { description: "Reembolso solicitado por el cliente" });
    if (refundResp.status < 200 || refundResp.status >= 300) {
        throw new OrderCancellationError("No se pudo procesar el reembolso en OpenPay", 400);
    }
}
async function markOrderCancelledInDb(idOrder, userId) {
    await prismaClient_1.prisma.order.update({
        where: { idOrder },
        data: { status: "cancelled", updatedAt: new Date() },
    });
    await prismaClient_1.prisma.sales.updateMany({
        where: { userId, orderId: idOrder },
        data: { status: "cancelled" },
    });
    await prismaClient_1.prisma.shipments.updateMany({
        where: { orderId: idOrder },
        data: { status: "cancelado" },
    });
}
async function cancelOrderWithRefund(params) {
    const { idOrder, userId } = params;
    const order = await prismaClient_1.prisma.order.findUnique({
        where: { idOrder },
    });
    if (!order) {
        throw new OrderCancellationError(`Orden ${idOrder} no encontrada`, 404);
    }
    if (Number(order.userId) !== Number(userId)) {
        throw new OrderCancellationError("No autorizado para cancelar esta orden", 403);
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
    const shipments = await prismaClient_1.prisma.shipments.findMany({
        where: { orderId: idOrder },
        select: { status: true },
    });
    const blockedShipment = shipments.find((shipment) => core_1.NON_CANCELLABLE_SHIPMENT_STATUSES.has(String(shipment.status ?? "").toLowerCase().trim()));
    if (blockedShipment) {
        throw new OrderCancellationError("No es posible cancelar ni reembolsar la compra porque el envío ya fue enviado, entregado o está listo para recoger.", 400);
    }
    assertOrderWithinCancellationWindow(order);
    let refunded = false;
    if (requiresMercadoPagoRefund(order)) {
        const paymentId = order.idPayMP?.toString();
        if (!paymentId) {
            throw new OrderCancellationError("La orden no tiene un pago de Mercado Pago asociado", 400);
        }
        await refundMercadoPagoPayment(paymentId);
        refunded = true;
    }
    else if (requiresOpenPayRefund(order)) {
        await refundOpenPayCharge(idOrder);
        refunded = true;
    }
    await markOrderCancelledInDb(idOrder, userId);
    (0, socket_handler_1.emitEvent)("cancelledCompra", {
        idOrder,
        idUser: userId,
        status: "cancelado",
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
//# sourceMappingURL=orderCancellation.service.js.map