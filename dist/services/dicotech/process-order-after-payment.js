"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.orderHasDicotechProducts = orderHasDicotechProducts;
exports.processDicotechOrderAfterPayment = processDicotechOrderAfterPayment;
const dicotech_constants_1 = require("../../constants/dicotech.constants");
const dicotech_logger_util_1 = require("../../utils/dicotech-logger.util");
const dicotech_order_service_1 = require("./dicotech-order.service");
function orderHasDicotechProducts(sales) {
    return sales.some((sale) => Number(sale.products?.providerId) === dicotech_constants_1.DICOTECH_PROVIDER_ID);
}
async function processDicotechOrderAfterPayment(orderId, sales, shipments) {
    (0, dicotech_logger_util_1.logDicotechService)("processDicotechOrderAfterPayment", "in", {
        orderId,
        dicotechLines: sales.filter((sale) => Number(sale.products?.providerId) === dicotech_constants_1.DICOTECH_PROVIDER_ID).length,
    });
    if (!orderHasDicotechProducts(sales)) {
        (0, dicotech_logger_util_1.logDicotechService)("processDicotechOrderAfterPayment", "out", {
            orderId,
            skipped: true,
        });
        return { ok: true, skipped: true, orderId };
    }
    try {
        const normalizedSales = sales
            .filter((sale) => sale.products)
            .map((sale) => ({
            productId: sale.productId,
            shipmentId: sale.shipmentId ?? null,
            quantity: sale.quantity,
            products: {
                idProduct: sale.products.idProduct ?? sale.productId,
                idProductExt: sale.products.idProductExt ?? null,
                price: sale.products.price ?? 0,
                providerId: sale.products.providerId ?? 0,
            },
            shipments: sale.shipments ?? null,
        }));
        const result = await (0, dicotech_order_service_1.fulfillDicotechOrderFromSales)({
            orderId,
            sales: normalizedSales,
            shipments,
        });
        (0, dicotech_logger_util_1.logDicotechService)("processDicotechOrderAfterPayment", "out", result);
        return { ok: true, ...result };
    }
    catch (error) {
        const message = error instanceof Error ? error.message : "Error post-pago Dicotech";
        (0, dicotech_logger_util_1.logDicotechService)("processDicotechOrderAfterPayment", "error", {
            orderId,
            message,
        });
        return { ok: false, orderId, error: message };
    }
}
//# sourceMappingURL=process-order-after-payment.js.map