"use strict";
/**
 * Clasifica errores de webhooks de pago para decidir 200 vs 5xx (retry del proveedor).
 *
 * - Retryable: fallo transitorio (DB, red, timeout) → el proveedor debe reintentar.
 * - No retryable: payload inválido / regla de negocio → ACK 200 para no ciclar eterno.
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.WebhookRetryableError = void 0;
exports.isRetryableWebhookError = isRetryableWebhookError;
class WebhookRetryableError extends Error {
    retryable = true;
    constructor(message, options) {
        super(message, options?.cause !== undefined ? { cause: options.cause } : undefined);
        this.name = "WebhookRetryableError";
    }
}
exports.WebhookRetryableError = WebhookRetryableError;
function isRetryableWebhookError(error) {
    if (!error)
        return false;
    if (error instanceof WebhookRetryableError)
        return true;
    if (error?.retryable === true)
        return true;
    const code = String(error?.code ??
        error?.cause?.code ??
        "").toUpperCase();
    if ([
        "ECONNRESET",
        "ECONNREFUSED",
        "ETIMEDOUT",
        "EAI_AGAIN",
        "ENOTFOUND",
        "EPIPE",
        "P1001", // Prisma: can't reach DB
        "P1002",
        "P1008",
        "P1017",
        "P2024", // timed out fetching connection
    ].includes(code)) {
        return true;
    }
    const message = String(error?.message ?? error?.msg ?? error).toLowerCase();
    if (message.includes("timeout") ||
        message.includes("timed out") ||
        message.includes("connection") ||
        message.includes("econnreset") ||
        message.includes("socket hang up") ||
        message.includes("too many connections") ||
        (message.includes("prisma") && message.includes("connect"))) {
        return true;
    }
    return false;
}
//# sourceMappingURL=webhookRetry.util.js.map