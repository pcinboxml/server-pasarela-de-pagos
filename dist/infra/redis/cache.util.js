"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.cacheGetJson = cacheGetJson;
exports.cacheSetJson = cacheSetJson;
exports.cacheSetNx = cacheSetNx;
const redis_client_1 = require("./redis.client");
async function cacheGetJson(key) {
    try {
        const redis = await (0, redis_client_1.ensureRedisConnected)();
        if (!redis)
            return null;
        const raw = await redis.get(key);
        if (!raw)
            return null;
        return JSON.parse(raw);
    }
    catch {
        return null;
    }
}
async function cacheSetJson(key, value, ttlSec) {
    try {
        const redis = await (0, redis_client_1.ensureRedisConnected)();
        if (!redis)
            return;
        await redis.set(key, JSON.stringify(value), "EX", ttlSec);
    }
    catch {
        // fail-open
    }
}
async function cacheSetNx(key, value, ttlSec) {
    try {
        const redis = await (0, redis_client_1.ensureRedisConnected)();
        if (!redis)
            return null;
        const result = await redis.set(key, value, "EX", ttlSec, "NX");
        return result === "OK";
    }
    catch {
        return null;
    }
}
//# sourceMappingURL=cache.util.js.map