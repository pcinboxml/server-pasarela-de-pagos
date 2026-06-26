"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.orderHasTechsmartProducts = exports.orderHasTechSmartProducts = void 0;
exports.processTechSmartOrderAfterPayment = processTechSmartOrderAfterPayment;
const techsmart_logger_util_1 = require("../../utils/techsmart-logger.util");
const core_1 = require("@pcinbox/core");
Object.defineProperty(exports, "orderHasTechSmartProducts", { enumerable: true, get: function () { return core_1.orderHasTechsmartProducts; } });
Object.defineProperty(exports, "orderHasTechsmartProducts", { enumerable: true, get: function () { return core_1.orderHasTechsmartProducts; } });
/**
 * Tras el pago del cliente NO se envía pedido/guía a TechSmart.
 * Ese flujo lo ejecuta pcinbox_admin (Generar pedido → Vincular guía → Facturar).
 */
async function processTechSmartOrderAfterPayment(idOrder) {
    (0, techsmart_logger_util_1.logTechSmartService)("processTechSmartOrderAfterPayment", "in", { idOrder });
    const result = {
        ok: true,
        deferred: true,
        idOrder,
        message: "Pedido TechSmart pendiente de procesar en pcinbox_admin (no se envía al WS al pagar).",
    };
    (0, techsmart_logger_util_1.logTechSmartService)("processTechSmartOrderAfterPayment", "out", result);
    return result;
}
//# sourceMappingURL=process-order-after-payment.js.map