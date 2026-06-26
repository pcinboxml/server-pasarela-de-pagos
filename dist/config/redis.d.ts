import IORedis from "ioredis";
export declare function isQueueEnabled(): boolean;
export declare function getRedisConnection(): IORedis | null;
export declare function closeRedisConnection(): Promise<void>;
//# sourceMappingURL=redis.d.ts.map