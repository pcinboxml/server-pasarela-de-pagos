"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.resolveDicotechRateLimitOperation = resolveDicotechRateLimitOperation;
exports.acquireDicotechRateLimitSlot = acquireDicotechRateLimitSlot;
exports.resetDicotechRateLimitersForTests = resetDicotechRateLimitersForTests;
const dicotech_constants_1 = require("../constants/dicotech.constants");
const RATE_LIMITS = {
    "get-product": {
        maxRequests: dicotech_constants_1.DICOTECH_GET_PRODUCT_RATE_PER_MINUTE,
        windowMs: 60_000,
    },
    "get-product-sheet": {
        maxRequests: dicotech_constants_1.DICOTECH_GET_PRODUCT_SHEET_RATE_PER_MINUTE,
        windowMs: 60_000,
    },
    "create-purchase": {
        maxRequests: dicotech_constants_1.DICOTECH_CREATE_PURCHASE_RATE_PER_HOUR,
        windowMs: 3_600_000,
    },
    "get-purchase": {
        maxRequests: dicotech_constants_1.DICOTECH_GET_PURCHASE_RATE_PER_MINUTE,
        windowMs: 60_000,
    },
    "set-tracking": {
        maxRequests: dicotech_constants_1.DICOTECH_SET_TRACKING_RATE_PER_HOUR,
        windowMs: 3_600_000,
    },
    default: {
        maxRequests: dicotech_constants_1.DICOTECH_DEFAULT_RATE_PER_MINUTE,
        windowMs: 60_000,
    },
};
function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
}
class SlidingWindowRateLimiter {
    maxRequests;
    windowMs;
    timestamps = [];
    tail = Promise.resolve();
    constructor(maxRequests, windowMs) {
        this.maxRequests = maxRequests;
        this.windowMs = windowMs;
    }
    async acquire() {
        this.tail = this.tail.then(async () => {
            if (process.env.DICOTECH_RATE_LIMIT_ENABLED === "false") {
                return;
            }
            while (true) {
                const now = Date.now();
                while (this.timestamps.length > 0 &&
                    now - this.timestamps[0] >= this.windowMs) {
                    this.timestamps.shift();
                }
                if (this.timestamps.length < this.maxRequests) {
                    this.timestamps.push(now);
                    return;
                }
                const oldest = this.timestamps[0];
                const waitMs = Math.max(this.windowMs - (now - oldest) + 25, 50);
                await sleep(waitMs);
            }
        });
        await this.tail;
    }
}
const limiters = new Map();
function getLimiter(operation) {
    let limiter = limiters.get(operation);
    if (!limiter) {
        const config = RATE_LIMITS[operation];
        limiter = new SlidingWindowRateLimiter(config.maxRequests, config.windowMs);
        limiters.set(operation, limiter);
    }
    return limiter;
}
function resolveDicotechRateLimitOperation(path, explicitOperation) {
    const normalized = (explicitOperation ?? path).toLowerCase();
    if (normalized.includes("get-product-sheet")) {
        return "get-product-sheet";
    }
    if (normalized.includes("get-product")) {
        return "get-product";
    }
    if (normalized.includes("create-purchase")) {
        return "create-purchase";
    }
    if (normalized.includes("get-purchase")) {
        return "get-purchase";
    }
    if (normalized.includes("set-tracking")) {
        return "set-tracking";
    }
    return "default";
}
/** Espera turno según guía Zegucom (Jun 2026) antes de llamar a la API. */
async function acquireDicotechRateLimitSlot(path, explicitOperation) {
    const operation = resolveDicotechRateLimitOperation(path, explicitOperation);
    await getLimiter(operation).acquire();
    return operation;
}
/** Para pruebas: reinicia contadores en memoria. */
function resetDicotechRateLimitersForTests() {
    limiters.clear();
}
//# sourceMappingURL=dicotech-rate-limiter.util.js.map