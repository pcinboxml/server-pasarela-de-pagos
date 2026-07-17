import type { ConnectionOptions } from "bullmq";
export declare function isQueueEnabled(): boolean;
export declare function getRedisConnectionOptions(): ConnectionOptions | null;
/** @deprecated Usar getRedisConnectionOptions; BullMQ crea sus propias conexiones ioredis. */
export declare function getRedisConnection(): ConnectionOptions | null;
export declare function closeRedisConnection(): Promise<void>;
//# sourceMappingURL=redis.d.ts.map