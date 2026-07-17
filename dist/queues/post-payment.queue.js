"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.POST_PAYMENT_QUEUE_NAME = void 0;
exports.getPostPaymentQueue = getPostPaymentQueue;
exports.enqueuePostPaymentJob = enqueuePostPaymentJob;
exports.closePostPaymentQueue = closePostPaymentQueue;
const bullmq_1 = require("bullmq");
const redis_1 = require("../config/redis");
exports.POST_PAYMENT_QUEUE_NAME = "post-payment";
let postPaymentQueue = null;
function getPostPaymentMaxAttempts() {
    const parsed = Number(process.env.POST_PAYMENT_MAX_ATTEMPTS ?? 5);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 5;
}
function getPostPaymentQueue() {
    if (!(0, redis_1.isQueueEnabled)()) {
        return null;
    }
    const connection = (0, redis_1.getRedisConnectionOptions)();
    if (!connection) {
        return null;
    }
    if (!postPaymentQueue) {
        postPaymentQueue = new bullmq_1.Queue(exports.POST_PAYMENT_QUEUE_NAME, {
            connection,
            defaultJobOptions: {
                attempts: getPostPaymentMaxAttempts(),
                backoff: {
                    type: "exponential",
                    delay: 30_000,
                },
                removeOnComplete: 100,
                removeOnFail: 500,
            },
        });
    }
    return postPaymentQueue;
}
function isDuplicateJobError(error) {
    const message = error instanceof Error ? error.message : String(error);
    return message.toLowerCase().includes("job") && message.toLowerCase().includes("exist");
}
async function enqueuePostPaymentJob(data) {
    const queue = getPostPaymentQueue();
    if (!queue) {
        return false;
    }
    try {
        await queue.add("fulfill", data, {
            jobId: `post-payment:${data.orderId}`,
        });
        console.log(`[queue][post-payment] Orden ${data.orderId} encolada (${data.gateway}).`);
        return true;
    }
    catch (error) {
        if (isDuplicateJobError(error)) {
            console.log(`[queue][post-payment] Orden ${data.orderId} ya estaba encolada.`);
            return true;
        }
        console.error(`[queue][post-payment] No se pudo encolar orden ${data.orderId}:`, error instanceof Error ? error.message : error);
        return false;
    }
}
async function closePostPaymentQueue() {
    if (!postPaymentQueue) {
        return;
    }
    await postPaymentQueue.close();
    postPaymentQueue = null;
}
//# sourceMappingURL=post-payment.queue.js.map