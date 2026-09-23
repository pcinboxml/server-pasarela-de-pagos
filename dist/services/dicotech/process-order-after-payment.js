"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.orderHasDicotechProducts = void 0;
exports.processDicotechOrderAfterPayment = processDicotechOrderAfterPayment;
const dicotech_constants_1 = require("../../constants/dicotech.constants");
const dicotech_logger_util_1 = require("../../utils/dicotech-logger.util");
const core_1 = require("@pcinbox/core");
Object.defineProperty(exports, "orderHasDicotechProducts", { enumerable: true, get: function () { return core_1.orderHasDicotechProducts; } });
const dicotech_order_service_1 = require("./dicotech-order.service");
async function processDicotechOrderAfterPayment(orderId, sales, shipments) {
    (0, dicotech_logger_util_1.logDicotechService)("processDicotechOrderAfterPayment", "in", {
        orderId,
        dicotechLines: sales.filter((sale) => Number(sale.products?.providerId) === dicotech_constants_1.DICOTECH_PROVIDER_ID).length,
    });
    if (!(0, core_1.orderHasDicotechProducts)(sales)) {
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
            purchaseId: sale.purchaseId ?? null,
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
        if ("skipped" in result && result.skipped) {
            (0, dicotech_logger_util_1.logDicotechService)("processDicotechOrderAfterPayment", "out", result);
            return { ok: true, ...result };
        }
        const purchases = result.purchases ?? [];
        const failedPurchases = purchases.filter((purchase) => !purchase.purchaseId);
        if (purchases.length === 0 || failedPurchases.length > 0) {
            const error = purchases.length === 0
                ? "Dicotech: no se crearon compras para la orden"
                : `Dicotech: ${failedPurchases.length}/${purchases.length} línea(s) sin purchaseId`;
            (0, dicotech_logger_util_1.logDicotechService)("processDicotechOrderAfterPayment", "error", {
                orderId,
                error,
                purchases,
            });
            return {
                ok: false,
                ...result,
                orderId,
                error,
            };
        }
        if (result.trackingSyncFailed) {
            const error = "trackingOnlyRetry" in result && result.trackingOnlyRetry
                ? "Dicotech: set-tracking falló al reintentar con purchaseId existente"
                : "Dicotech: create-purchase OK pero set-tracking falló";
            (0, dicotech_logger_util_1.logDicotechService)("processDicotechOrderAfterPayment", "error", {
                orderId,
                error,
                purchases,
            });
            return {
                ok: false,
                ...result,
                orderId,
                trackingSyncFailed: true,
                error,
            };
        }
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