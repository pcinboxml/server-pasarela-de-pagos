"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.registerWebhookEvent = registerWebhookEvent;
exports.buildOpenPayWebhookEventId = buildOpenPayWebhookEventId;
exports.buildMercadoPagoWebhookEventId = buildMercadoPagoWebhookEventId;
exports.shouldProcessWebhookEvent = shouldProcessWebhookEvent;
const client_1 = require("@prisma/client");
const prismaClient_1 = require("../db/prismaClient");
const cache_util_1 = require("../infra/redis/cache.util");
const redis_client_1 = require("../infra/redis/redis.client");
function isUniqueConstraintError(error) {
    return (error instanceof client_1.Prisma.PrismaClientKnownRequestError &&
        error.code === "P2002");
}
async function registerWebhookEvent(params) {
    const eventId = params.eventId.trim();
    if (!eventId) {
        return "new";
    }
    try {
        await prismaClient_1.prisma.payment_webhook_events.create({
            data: {
                gateway: params.gateway,
                eventId,
                orderId: params.orderId ?? null,
                processedAt: new Date(),
            },
        });
        return "new";
    }
    catch (error) {
        if (isUniqueConstraintError(error)) {
            return "duplicate";
        }
        throw error;
    }
}
function buildOpenPayWebhookEventId(event) {
    const type = String(event.type || "unknown");
    const transactionId = String(event.transaction?.id ?? event.transaction?.order_id ?? "no-tx");
    return `${type}:${transactionId}`;
}
function buildMercadoPagoWebhookEventId(paymentId, event) {
    const action = String(event.action ?? event.type ?? "payment");
    return `${paymentId}:${action}`;
}
/** Redis SET NX + unique DB insert — evita procesar webhooks duplicados. */
async function shouldProcessWebhookEvent(params) {
    const eventId = params.eventId.trim();
    if (!eventId)
        return true;
    if ((0, redis_client_1.isRedisConfigured)()) {
        const redisKey = `webhook:${params.gateway}:${eventId}`;
        const acquired = await (0, cache_util_1.cacheSetNx)(redisKey, "1", 86_400);
        if (acquired === false) {
            return false;
        }
    }
    return (await registerWebhookEvent(params)) === "new";
}
//# sourceMappingURL=webhook-dedup.service.js.map