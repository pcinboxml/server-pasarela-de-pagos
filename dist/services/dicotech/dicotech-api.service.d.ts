export declare class DicotechApiError extends Error {
    readonly responseCode?: number;
    readonly httpStatus?: number;
    readonly retryAfterSeconds?: number;
    constructor(message: string, options?: {
        responseCode?: number;
        httpStatus?: number;
        retryAfterSeconds?: number;
    });
}
/** Mensaje claro según guía Zegucom (IP whitelist, credenciales, rate limit). */
export declare function formatDicotechHttpError(error: unknown): string;
/**
 * POST a /services/* con reintentos si Zegucom responde 214 (rate limit) o Retry-After.
 */
export declare function postDicotechService<T = unknown>(path: string, requestBody: Record<string, unknown>, options?: {
    maxRetries?: number;
    operation?: string;
}): Promise<T>;
/** Consulta existencia en lotes de hasta 50 (guía Zegucom). */
export declare function postDicotechGetProductBatched(items: Array<{
    code: string;
    store: number;
}>, extra?: Record<string, unknown>): Promise<Array<{
    code: string;
    store: number;
    row: unknown;
}>>;
//# sourceMappingURL=dicotech-api.service.d.ts.map