"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.DELIVERY_EMAIL_DEBOUNCE_QUEUE_NAME = void 0;
exports.getDeliveryEmailDebounceQueue = getDeliveryEmailDebounceQueue;
exports.enqueueDebouncedDeliveryEmail = enqueueDebouncedDeliveryEmail;
exports.closeDeliveryEmailDebounceQueue = closeDeliveryEmailDebounceQueue;
const bullmq_1 = require("bullmq");
const redis_1 = require("../config/redis");
exports.DELIVERY_EMAIL_DEBOUNCE_QUEUE_NAME = "delivery-email-debounce";
let deliveryEmailDebounceQueue = null;
function getDeliveryEmailDebounceQueue() {
    if (!(0, redis_1.isQueueEnabled)())
        return null;
    const connection = (0, redis_1.getRedisConnectionOptions)();
    if (!connection)
        return null;
    if (!deliveryEmailDebounceQueue) {
        deliveryEmailDebounceQueue = new bullmq_1.Queue(exports.DELIVERY_EMAIL_DEBOUNCE_QUEUE_NAME, {
            connection,
            defaultJobOptions: {
                attempts: 3,
                backoff: { type: "exponential", delay: 5_000 },
                removeOnComplete: 200,
                removeOnFail: 500,
            },
        });
    }
    return deliveryEmailDebounceQueue;
}
function toJobId(redisKey) {
    return redisKey.replace(/[^a-zA-Z0-9_-]/g, "-").slice(0, 120);
}
/** Encola (o reemplaza) un envío retrasado. Sobrevive reinicios si Redis/BullMQ están activos. */
async function enqueueDebouncedDeliveryEmail(data, delayMs) {
    const queue = getDeliveryEmailDebounceQueue();
    if (!queue)
        return false;
    const jobId = toJobId(data.redisKey);
    try {
        const existing = await queue.getJob(jobId);
        if (existing) {
            await existing.remove();
        }
        await queue.add("flush", data, {
            jobId,
            delay: Math.max(0, delayMs),
        });
        console.log(`[queue][delivery-email-debounce] Orden ${data.orderId} status=${data.status} en ${delayMs}ms`);
        return true;
    }
    catch (error) {
        console.error(`[queue][delivery-email-debounce] No se pudo encolar:`, error instanceof Error ? error.message : error);
        return false;
    }
}
async function closeDeliveryEmailDebounceQueue() {
    if (!deliveryEmailDebounceQueue)
        return;
    await deliveryEmailDebounceQueue.close();
    deliveryEmailDebounceQueue = null;
}
//# sourceMappingURL=delivery-email-debounce.queue.js.map