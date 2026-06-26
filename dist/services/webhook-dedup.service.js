"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.registerWebhookEvent = registerWebhookEvent;
exports.buildOpenPayWebhookEventId = buildOpenPayWebhookEventId;
exports.buildMercadoPagoWebhookEventId = buildMercadoPagoWebhookEventId;
const client_1 = require("@prisma/client");
const prismaClient_1 = require("../db/prismaClient");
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
//# sourceMappingURL=webhook-dedup.service.js.map