"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.startDeliveryEmailDebounceWorker = startDeliveryEmailDebounceWorker;
exports.closeDeliveryEmailDebounceWorker = closeDeliveryEmailDebounceWorker;
const bullmq_1 = require("bullmq");
const redis_1 = require("../config/redis");
const delivery_email_debounce_queue_1 = require("../queues/delivery-email-debounce.queue");
const delivery_email_debounce_service_1 = require("../services/delivery-email-debounce.service");
let deliveryEmailDebounceWorker = null;
async function startDeliveryEmailDebounceWorker() {
    if (!(0, redis_1.isQueueEnabled)() || deliveryEmailDebounceWorker)
        return;
    const connection = (0, redis_1.getRedisConnectionOptions)();
    if (!connection)
        return;
    deliveryEmailDebounceWorker = new bullmq_1.Worker(delivery_email_debounce_queue_1.DELIVERY_EMAIL_DEBOUNCE_QUEUE_NAME, async (job) => {
        await (0, delivery_email_debounce_service_1.flushDebouncedDeliveryEmail)(job.data);
    }, { connection, concurrency: 2 });
    deliveryEmailDebounceWorker.on("completed", (job) => {
        console.log(`[worker][delivery-email-debounce] OK job=${job.id} orden=${job.data.orderId}`);
    });
    deliveryEmailDebounceWorker.on("failed", (job, error) => {
        console.error(`[worker][delivery-email-debounce] FAIL job=${job?.id}:`, error.message);
    });
    console.log("[worker][delivery-email-debounce] iniciado");
}
async function closeDeliveryEmailDebounceWorker() {
    if (!deliveryEmailDebounceWorker)
        return;
    await deliveryEmailDebounceWorker.close();
    deliveryEmailDebounceWorker = null;
}
//# sourceMappingURL=delivery-email-debounce.worker.js.map