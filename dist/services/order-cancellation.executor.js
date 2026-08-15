"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.resolveOrderCancellationGateway = resolveOrderCancellationGateway;
exports.executeOrderCancellation = executeOrderCancellation;
exports.executeAdminOrderCancellation = executeAdminOrderCancellation;
const openpay_1 = __importDefault(require("../config/openpay"));
const mercadopago_1 = require("../config/mercadopago");
const prismaClient_1 = require("../db/prismaClient");
const mercadopago_2 = require("mercadopago");
const socket_handler_1 = require("../socket/socket.handler");
const order_cancellation_service_1 = require("./order-cancellation.service");
function resolveOrderCancellationGateway(order) {
    if (order.idPayMP) {
        return "mercadopago";
    }
    const payMethod = String(order.pay_method || "").toLowerCase();
    if (payMethod === "mercadopago") {
        return "mercadopago";
    }
    if (payMethod === "tarjeta_de_credito" ||
        payMethod === "tarjeta_de_debito") {
        return "openpay";
    }
    return "manual";
}
async function markOrderCancelledLocally(idOrder, userId, meta) {
    await prismaClient_1.prisma.order.update({
        where: { idOrder: Number(idOrder) },
        data: {
            status: "cancelled",
            updatedAt: new Date(),
        },
    });
    await prismaClient_1.prisma.sales.updateMany({
        where: {
            userId: Number(userId),
            orderId: Number(idOrder),
        },
        data: { status: "cancelled" },
    });
    await prismaClient_1.prisma.shipments.updateMany({
        where: { orderId: Number(idOrder) },
        data: { status: "cancelado" },
    });
    (0, socket_handler_1.emitEvent)("cancelledCompra", {
        idOrder: Number(idOrder),
        idUser: Number(userId),
        status: "cancelado",
        cancelReason: meta?.cancelReason ?? null,
        manualOverride: meta?.manualOverride === true,
        adminUserId: meta?.adminUserId ?? null,
    });
}
async function refundMercadoPagoPayment(paymentId) {
    const payment = new mercadopago_2.Payment(mercadopago_1.sdkMp);
    const result = await payment.get({ id: paymentId });
    if (!result) {
        throw new Error("Pago de Mercado Pago no encontrado");
    }
    const refunded = new mercadopago_2.PaymentRefund(mercadopago_1.sdkMp);
    const refundedMP = await refunded.create({ payment_id: paymentId });
    if (!refundedMP) {
        throw new Error("No se pudo procesar el reembolso en Mercado Pago. Comunícate con PCInBOX.");
    }
}
async function refundOpenPayCharge(idOrder) {
    const resp = await openpay_1.default.get(`/${process.env.MERCHANT_ID_OPENPAY}/charges?order_id=${idOrder}`);
    if (resp.status !== 200) {
        throw new Error("No se encontró el cargo de OpenPay para reembolsar");
    }
    const transactionId = resp.data[0]?.id;
    if (!transactionId) {
        throw new Error("OpenPay no devolvió un cargo válido para esta orden");
    }
    await openpay_1.default.post(`/${process.env.MERCHANT_ID_OPENPAY}/charges/${transactionId}/refund`, {
        description: "Reembolso solicitado por el cliente",
    });
}
async function executeOrderCancellation(params) {
    const { idOrder, userId } = params;
    await (0, order_cancellation_service_1.assertOrderCancellable)(idOrder, userId);
    const order = await prismaClient_1.prisma.order.findFirst({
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
    }
    else if (gateway === "openpay") {
        await refundOpenPayCharge(idOrder);
    }
    await markOrderCancelledLocally(idOrder, userId);
    return {
        idOrder,
        idUser: userId,
        status: "cancelado",
        gateway,
    };
}
/** Estados que jamás permiten cancelación/reembolso (ni con override admin). */
const HARD_BLOCKED_SHIPMENT_STATUSES = new Set(["entregado", "enviado"]);
async function executeAdminOrderCancellation(params) {
    const { idOrder, adminUserId, cancelReason, manualOverride = false } = params;
    const order = await prismaClient_1.prisma.order.findFirst({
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
    const hardBlockedShipment = order.shipments?.some((shipment) => HARD_BLOCKED_SHIPMENT_STATUSES.has(String(shipment.status ?? "").toLowerCase().trim()));
    if (hardBlockedShipment) {
        throw new Error("No se puede cancelar ni reembolsar: el envío ya fue enviado o entregado (incluye licencia digital enviada).");
    }
    if (!manualOverride) {
        const eligibility = await (0, order_cancellation_service_1.getAdminOrderCancellationStatus)(idOrder);
        if (!eligibility?.canCancel) {
            throw new Error(eligibility?.reason || "No es posible cancelar la compra");
        }
    }
    else {
        const eligibility = await (0, order_cancellation_service_1.getAdminOrderCancellationStatus)(idOrder);
        if (eligibility &&
            !eligibility.canCancel &&
            (eligibility.code === "TECHSMART_WINDOW" ||
                eligibility.code === "TECHSMART_SENT")) {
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
        }
        else if (gateway === "openpay") {
            await refundOpenPayCharge(idOrder);
        }
    }
    console.info(`[admin-cancel] order=${idOrder} customer=${orderUserId} admin=${adminUserId} override=${manualOverride} reason=${cancelReason}`);
    await markOrderCancelledLocally(idOrder, orderUserId, {
        cancelReason,
        manualOverride,
        adminUserId,
    });
    return {
        idOrder,
        idUser: orderUserId,
        status: "cancelado",
        gateway,
        cancelReason,
        manualOverride,
    };
}
//# sourceMappingURL=order-cancellation.executor.js.map