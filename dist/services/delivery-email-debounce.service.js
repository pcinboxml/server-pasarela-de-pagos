"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.getDeliveryEmailDebounceMs = getDeliveryEmailDebounceMs;
exports.scheduleDebouncedDeliveryEmail = scheduleDebouncedDeliveryEmail;
exports.flushDebouncedDeliveryEmail = flushDebouncedDeliveryEmail;
const cache_util_1 = require("../infra/redis/cache.util");
const delivery_email_debounce_queue_1 = require("../queues/delivery-email-debounce.queue");
const delivery_status_email_service_1 = require("./delivery-status-email.service");
const DEFAULT_DEBOUNCE_MS = 45_000;
const memoryTimers = new Map();
function getDeliveryEmailDebounceMs() {
    const parsed = Number(process.env.DELIVERY_EMAIL_DEBOUNCE_MS ?? DEFAULT_DEBOUNCE_MS);
    if (!Number.isFinite(parsed) || parsed < 0)
        return DEFAULT_DEBOUNCE_MS;
    return Math.floor(parsed);
}
/** Una sola cola por orden: varios cambios de envío/producto → un correo. */
function buildRedisKey(orderId) {
    return `delivery-email:debounce:${orderId}`;
}
/**
 * Programa un único correo tras X ms sin nuevos cambios de estatus
 * en la misma orden. Persistente vía Redis + BullMQ (o timer local).
 * Sobrevive a refresh/logout del admin.
 */
async function scheduleDebouncedDeliveryEmail(params) {
    const orderId = Number(params.orderId);
    const status = String(params.status || "").trim();
    if (!Number.isFinite(orderId) || orderId <= 0 || !status)
        return;
    const debounceMs = getDeliveryEmailDebounceMs();
    if (debounceMs === 0) {
        (0, delivery_status_email_service_1.notifyDeliveryStatusEmailFireAndForget)({
            orderId,
            status,
            source: "auto",
        });
        return;
    }
    const redisKey = buildRedisKey(orderId);
    const token = `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    const pending = {
        orderId,
        status,
        token,
        redisKey,
        scheduledAt: Date.now(),
    };
    const ttlSec = Math.ceil(debounceMs / 1000) + 120;
    await (0, cache_util_1.cacheSetJson)(redisKey, pending, ttlSec);
    const queued = await (0, delivery_email_debounce_queue_1.enqueueDebouncedDeliveryEmail)({
        orderId,
        status,
        token,
        redisKey,
    }, debounceMs);
    if (queued) {
        const existing = memoryTimers.get(redisKey);
        if (existing) {
            clearTimeout(existing);
            memoryTimers.delete(redisKey);
        }
        return;
    }
    // Fallback sin cola: timer en proceso + payload en Redis.
    const previous = memoryTimers.get(redisKey);
    if (previous)
        clearTimeout(previous);
    const timer = setTimeout(() => {
        memoryTimers.delete(redisKey);
        void flushDebouncedDeliveryEmail(pending);
    }, debounceMs);
    memoryTimers.set(redisKey, timer);
    console.log(`[delivery-email-debounce] Orden ${orderId} status=${status} en ${debounceMs}ms (memoria+redis, scope=order)`);
}
async function flushDebouncedDeliveryEmail(job) {
    const current = await (0, cache_util_1.cacheGetJson)(job.redisKey);
    // Si hay un payload más nuevo en Redis, este flush quedó obsoleto.
    if (current && current.token !== job.token) {
        console.log(`[delivery-email-debounce] Skip obsoleto orden=${job.orderId} (token distinto)`);
        return;
    }
    await (0, cache_util_1.cacheDel)(job.redisKey);
    // Siempre correo de orden completa (sin idShipment/idSale).
    (0, delivery_status_email_service_1.notifyDeliveryStatusEmailFireAndForget)({
        orderId: job.orderId,
        status: job.status,
        source: "auto",
    });
}
//# sourceMappingURL=delivery-email-debounce.service.js.map