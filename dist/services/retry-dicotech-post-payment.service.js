"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.retryDicotechPostPayment = retryDicotechPostPayment;
const prismaClient_1 = require("../db/prismaClient");
const core_1 = require("@pcinbox/core");
const process_order_after_payment_1 = require("./dicotech/process-order-after-payment");
const dicotech_logger_util_1 = require("../utils/dicotech-logger.util");
/**
 * Reintento manual (admin) del fulfill Dicotech post-pago:
 * create-purchase pendiente y/o set-tracking con purchaseId ya existente.
 */
async function retryDicotechPostPayment(orderId) {
    const id = Number(orderId);
    if (!Number.isFinite(id) || id <= 0) {
        throw new Error("idOrder inválido");
    }
    const sales = await prismaClient_1.prisma.sales.findMany({
        where: { orderId: id },
        include: { products: true, shipments: true },
    });
    if (sales.length === 0) {
        throw new Error(`Orden ${id} sin ventas`);
    }
    if (!(0, core_1.orderHasDicotechProducts)(sales)) {
        throw new Error(`Orden ${id} no tiene productos Dicotech`);
    }
    const paidLine = sales.some((sale) => String(sale.status) === "paid");
    if (!paidLine) {
        throw new Error(`Orden ${id} no tiene líneas pagadas; no se reintenta Dicotech`);
    }
    const shipments = await prismaClient_1.prisma.shipments.findMany({
        where: { orderId: id },
    });
    (0, dicotech_logger_util_1.logDicotechService)("retryDicotechPostPayment", "in", {
        orderId: id,
        salesCount: sales.length,
    });
    const dicotech = await (0, process_order_after_payment_1.processDicotechOrderAfterPayment)(id, sales, shipments);
    (0, dicotech_logger_util_1.logDicotechService)("retryDicotechPostPayment", "out", {
        orderId: id,
        ok: dicotech.ok,
        error: "error" in dicotech ? dicotech.error : undefined,
    });
    return { orderId: id, dicotech };
}
//# sourceMappingURL=retry-dicotech-post-payment.service.js.map