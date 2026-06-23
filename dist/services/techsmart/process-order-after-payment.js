"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.processTechSmartOrderAfterPayment = processTechSmartOrderAfterPayment;
exports.orderHasTechSmartProducts = orderHasTechSmartProducts;
const techsmart_constants_1 = require("../../constants/techsmart.constants");
const techsmart_order_service_1 = require("./techsmart-order.service");
const techsmart_logger_util_1 = require("../../utils/techsmart-logger.util");
async function processTechSmartOrderAfterPayment(idOrder) {
    (0, techsmart_logger_util_1.logTechSmartService)("processTechSmartOrderAfterPayment", "in", { idOrder });
    try {
        const result = await (0, techsmart_order_service_1.generarPedidoFromOrder)(Number(idOrder), {
            failSilently: true,
        });
        (0, techsmart_logger_util_1.logTechSmartService)("processTechSmartOrderAfterPayment", "out", result);
        return { ok: true, result };
    }
    catch (error) {
        const message = error instanceof Error ? error.message : "Error post-pago TechSmart";
        (0, techsmart_logger_util_1.logTechSmartService)("processTechSmartOrderAfterPayment", "error", {
            idOrder,
            message,
        });
        return { ok: false, idOrder, error: message };
    }
}
function orderHasTechSmartProducts(sales) {
    return sales.some((sale) => Number(sale.products?.providerId) === techsmart_constants_1.TECHSMART_PROVIDER_ID);
}
//# sourceMappingURL=process-order-after-payment.js.map