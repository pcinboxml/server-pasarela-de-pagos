export declare function cacheGetJson<T>(key: string): Promise<T | null>;
export declare function cacheSetJson(key: string, value: unknown, ttlSec: number): Promise<void>;
export declare function cacheSetNx(key: string, value: string, ttlSec: number): Promise<boolean | null>;
//# sourceMappingURL=cache.util.d.ts.map