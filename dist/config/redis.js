"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.isQueueEnabled = isQueueEnabled;
exports.getRedisConnectionOptions = getRedisConnectionOptions;
exports.getRedisConnection = getRedisConnection;
exports.closeRedisConnection = closeRedisConnection;
function isQueueEnabled() {
    return (process.env.QUEUE_ENABLED !== "false" &&
        Boolean(process.env.REDIS_URL?.trim()));
}
function getRedisConnectionOptions() {
    if (!isQueueEnabled()) {
        return null;
    }
    return {
        url: process.env.REDIS_URL.trim(),
        maxRetriesPerRequest: null,
        enableReadyCheck: false,
    };
}
/** @deprecated Usar getRedisConnectionOptions; BullMQ crea sus propias conexiones ioredis. */
function getRedisConnection() {
    return getRedisConnectionOptions();
}
async function closeRedisConnection() {
    // Las conexiones Redis las cierran Queue.close() y Worker.close().
}
//# sourceMappingURL=redis.js.map