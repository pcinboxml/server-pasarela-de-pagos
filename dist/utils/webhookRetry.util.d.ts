/**
 * Clasifica errores de webhooks de pago para decidir 200 vs 5xx (retry del proveedor).
 *
 * - Retryable: fallo transitorio (DB, red, timeout) → el proveedor debe reintentar.
 * - No retryable: payload inválido / regla de negocio → ACK 200 para no ciclar eterno.
 */
export declare class WebhookRetryableError extends Error {
    readonly retryable: true;
    constructor(message: string, options?: {
        cause?: unknown;
    });
}
export declare function isRetryableWebhookError(error: unknown): boolean;
//# sourceMappingURL=webhookRetry.util.d.ts.map