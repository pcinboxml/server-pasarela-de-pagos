"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.dispatchPostPaymentOrder = dispatchPostPaymentOrder;
const post_payment_queue_1 = require("../queues/post-payment.queue");
const redis_1 = require("../config/redis");
const process_order_after_payment_service_1 = require("./process-order-after-payment.service");
async function dispatchPostPaymentOrder(params) {
    const paymentReference = String(params.paymentReference || "").trim();
    const jobData = {
        orderId: params.orderId,
        gateway: params.gateway,
        ...(paymentReference ? { paymentReference } : {}),
    };
    if ((0, redis_1.isQueueEnabled)()) {
        const enqueued = await (0, post_payment_queue_1.enqueuePostPaymentJob)(jobData);
        if (enqueued) {
            return {
                mode: "queued",
                orderId: params.orderId,
                gateway: params.gateway,
            };
        }
        console.warn(`[post-payment] Cola no disponible para orden ${params.orderId}; ejecutando sync.`);
    }
    const result = await (0, process_order_after_payment_service_1.processOrderAfterPayment)({
        orderId: params.orderId,
        sales: params.sales,
        shipments: params.shipments,
    });
    return {
        mode: "sync",
        gateway: params.gateway,
        ...result,
    };
}
//# sourceMappingURL=post-payment-dispatch.service.js.map