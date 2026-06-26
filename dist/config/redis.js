"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.isQueueEnabled = isQueueEnabled;
exports.getRedisConnection = getRedisConnection;
exports.closeRedisConnection = closeRedisConnection;
const ioredis_1 = __importDefault(require("ioredis"));
let sharedConnection = null;
function isQueueEnabled() {
    return (process.env.QUEUE_ENABLED !== "false" &&
        Boolean(process.env.REDIS_URL?.trim()));
}
function getRedisConnection() {
    if (!isQueueEnabled()) {
        return null;
    }
    if (!sharedConnection) {
        sharedConnection = new ioredis_1.default(process.env.REDIS_URL, {
            maxRetriesPerRequest: null,
            enableReadyCheck: false,
        });
        sharedConnection.on("error", (error) => {
            console.error("[redis] Error de conexión:", error.message);
        });
    }
    return sharedConnection;
}
async function closeRedisConnection() {
    if (!sharedConnection) {
        return;
    }
    await sharedConnection.quit();
    sharedConnection = null;
}
//# sourceMappingURL=redis.js.map