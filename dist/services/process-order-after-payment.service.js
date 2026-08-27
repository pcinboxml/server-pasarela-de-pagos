"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.processOrderAfterPayment = processOrderAfterPayment;
const shipment_tracking_service_1 = require("./shipment-tracking.service");
const core_1 = require("@pcinbox/core");
const process_order_after_payment_1 = require("./dicotech/process-order-after-payment");
const process_order_after_payment_2 = require("./techsmart/process-order-after-payment");
const operational_alert_util_1 = require("../utils/operational-alert.util");
async function processOrderAfterPayment(params) {
    const { orderId, sales, shipments } = params;
    const result = {
        orderId,
        trackingAssigned: false,
    };
    try {
        await (0, shipment_tracking_service_1.assignCarrierTrackingNumbersForOrder)(orderId);
        result.trackingAssigned = true;
    }
    catch (trackingError) {
        console.error("Error al asignar números de guía para la orden:", orderId, trackingError);
    }
    if ((0, core_1.orderHasDicotechProducts)(sales)) {
        try {
            const dicoResult = await (0, process_order_after_payment_1.processDicotechOrderAfterPayment)(orderId, sales, shipments);
            result.dicotech = dicoResult;
            if (!dicoResult.ok) {
                const isTrackingFailure = "trackingSyncFailed" in dicoResult && dicoResult.trackingSyncFailed;
                console.warn(`[dicotech] Post-pago incompleto para orden ${orderId}; pago y BD registrados.`, dicoResult);
                (0, operational_alert_util_1.notifyOperationalAlertFireAndForget)({
                    level: isTrackingFailure ? "warning" : "error",
                    context: isTrackingFailure
                        ? "dicotech-set-tracking"
                        : "dicotech-post-payment",
                    message: isTrackingFailure
                        ? `Dicotech set-tracking falló para orden ${orderId}`
                        : `Post-pago Dicotech incompleto para orden ${orderId}`,
                    details: dicoResult,
                    dedupeKey: isTrackingFailure
                        ? `dicotech-set-tracking:${orderId}`
                        : `dicotech-post-payment:${orderId}`,
                });
            }
        }
        catch (error) {
            console.error("Error inesperado en lógica post-transacción con Dicotech:", error instanceof Error ? error.message : error);
            (0, operational_alert_util_1.notifyOperationalAlertFireAndForget)({
                level: "error",
                context: "dicotech-post-payment",
                message: `Error inesperado post-pago Dicotech orden ${orderId}`,
                details: error instanceof Error ? error.message : error,
                dedupeKey: `dicotech-post-payment-unexpected:${orderId}`,
            });
        }
    }
    if ((0, core_1.orderHasTechsmartProducts)(sales)) {
        const tsResult = await (0, process_order_after_payment_2.processTechSmartOrderAfterPayment)(orderId);
        result.techsmart = tsResult;
        if (tsResult.deferred) {
            console.log(`[techsmart] Orden ${orderId} pagada; procesamiento manual en pcinbox_admin.`);
        }
        else if (!tsResult.ok) {
            console.warn(`[techsmart] Post-pago incompleto para orden ${orderId}; pago y BD registrados.`, tsResult);
        }
    }
    return result;
}
//# sourceMappingURL=process-order-after-payment.service.js.map