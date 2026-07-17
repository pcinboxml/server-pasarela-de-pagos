"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.startPostPaymentWorker = startPostPaymentWorker;
exports.stopPostPaymentWorker = stopPostPaymentWorker;
const bullmq_1 = require("bullmq");
const redis_1 = require("../config/redis");
const prismaClient_1 = require("../db/prismaClient");
const post_payment_queue_1 = require("../queues/post-payment.queue");
const process_order_after_payment_service_1 = require("../services/process-order-after-payment.service");
const operational_alert_util_1 = require("../utils/operational-alert.util");
let postPaymentWorker = null;
function getPostPaymentConcurrency() {
    const parsed = Number(process.env.POST_PAYMENT_QUEUE_CONCURRENCY ?? 2);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 2;
}
async function handlePostPaymentJob(job) {
    const { orderId, gateway, paymentReference } = job.data;
    console.log(`[worker][post-payment] Procesando orden ${orderId} (${gateway}) intento ${job.attemptsMade + 1}/${job.opts.attempts ?? 1}${paymentReference ? ` ref=${paymentReference}` : ""}`);
    const sales = await prismaClient_1.prisma.sales.findMany({
        where: { orderId },
        include: { products: true, shipments: true },
    });
    const shipments = await prismaClient_1.prisma.shipments.findMany({
        where: { orderId },
    });
    if (sales.length === 0) {
        console.warn(`[worker][post-payment] Orden ${orderId} sin sales; job omitido.`);
        return { skipped: true, orderId };
    }
    const result = await (0, process_order_after_payment_service_1.processOrderAfterPayment)({
        orderId,
        sales,
        shipments,
    });
    if (result.dicotech && !result.dicotech.ok) {
        throw new Error(result.dicotech.error ||
            `Post-pago Dicotech incompleto para orden ${orderId}`);
    }
    return result;
}
async function startPostPaymentWorker() {
    if (!(0, redis_1.isQueueEnabled)() || postPaymentWorker) {
        return;
    }
    const connection = (0, redis_1.getRedisConnectionOptions)();
    if (!connection) {
        console.warn("[worker][post-payment] Redis no disponible; worker no iniciado.");
        return;
    }
    postPaymentWorker = new bullmq_1.Worker(post_payment_queue_1.POST_PAYMENT_QUEUE_NAME, handlePostPaymentJob, {
        connection,
        concurrency: getPostPaymentConcurrency(),
    });
    postPaymentWorker.on("completed", (job) => {
        console.log(`[worker][post-payment] Orden ${job.data.orderId} completada (job ${job.id}).`);
    });
    postPaymentWorker.on("failed", (job, error) => {
        const orderId = job?.data.orderId ?? "desconocida";
        const attempts = job?.opts.attempts ?? 1;
        const isFinalAttempt = job != null && job.attemptsMade + 1 >= Number(attempts);
        console.error(`[worker][post-payment] Orden ${orderId} falló:`, error.message);
        if (isFinalAttempt) {
            (0, operational_alert_util_1.notifyOperationalAlertFireAndForget)({
                level: "error",
                context: "post-payment",
                message: `Post-pago falló definitivamente para orden ${orderId}`,
                details: {
                    orderId: job?.data.orderId,
                    gateway: job?.data.gateway,
                    paymentReference: job?.data.paymentReference,
                    attempts: job?.attemptsMade,
                    error: error.message,
                },
                dedupeKey: `post-payment-failed:${orderId}`,
            });
        }
    });
    console.log(`[worker][post-payment] Worker activo (concurrency=${getPostPaymentConcurrency()}).`);
}
async function stopPostPaymentWorker() {
    if (!postPaymentWorker) {
        return;
    }
    await postPaymentWorker.close();
    postPaymentWorker = null;
}
//# sourceMappingURL=post-payment.worker.js.map