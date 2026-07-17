"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.DicotechApiError = void 0;
exports.formatDicotechHttpError = formatDicotechHttpError;
exports.postDicotechService = postDicotechService;
exports.postDicotechGetProductBatched = postDicotechGetProductBatched;
const axios_1 = __importDefault(require("axios"));
const dicotech_1 = require("../../config/dicotech");
const dicotech_constants_1 = require("../../constants/dicotech.constants");
const dicotech_logger_util_1 = require("../../utils/dicotech-logger.util");
const dicotech_rate_limiter_util_1 = require("../../utils/dicotech-rate-limiter.util");
class DicotechApiError extends Error {
    responseCode;
    httpStatus;
    retryAfterSeconds;
    constructor(message, options) {
        super(message);
        this.name = "DicotechApiError";
        if (options?.responseCode !== undefined) {
            this.responseCode = options.responseCode;
        }
        if (options?.httpStatus !== undefined) {
            this.httpStatus = options.httpStatus;
        }
        if (options?.retryAfterSeconds !== undefined) {
            this.retryAfterSeconds = options.retryAfterSeconds;
        }
    }
}
exports.DicotechApiError = DicotechApiError;
function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
}
function parseRetryAfterSeconds(headers) {
    const raw = headers?.["retry-after"] ?? headers?.["Retry-After"];
    if (raw == null)
        return undefined;
    const parsed = Number(raw);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : undefined;
}
/** Mensaje claro según guía Zegucom (IP whitelist, credenciales, rate limit). */
function formatDicotechHttpError(error) {
    if (error instanceof DicotechApiError) {
        return error.message;
    }
    if (axios_1.default.isAxiosError(error)) {
        const status = error.response?.status;
        const payload = error.response?.data?.response;
        const responseCode = Number(payload?.response_code);
        if (responseCode === 214) {
            const retryAfter = parseRetryAfterSeconds(error.response?.headers);
            return `Dicotech: límite de peticiones superado (214).${retryAfter ? ` Reintenta en ${retryAfter}s.` : ""}`;
        }
        if (responseCode === 207) {
            return `Dicotech: máximo ${dicotech_constants_1.DICOTECH_GET_PRODUCT_BATCH_SIZE} productos por consulta (207).`;
        }
        if (status === 403) {
            return ("Dicotech rechazó la solicitud (403). Lo más habitual es que la IP de salida no esté autorizada " +
                "(whitelist). Solicita el alta en contactoapidp@zegucom.com.mx con tu clave de cliente. " +
                "También verifica CLAVE_DICOTECH y PASSWORD_DICOTECH.");
        }
        if (payload?.message) {
            return String(payload.message);
        }
        if (status) {
            return `Error al consultar Dicotech (HTTP ${status}).`;
        }
    }
    if (error instanceof Error) {
        return error.message;
    }
    return "Error al consultar Dicotech.";
}
function assertBatchSize(items, operation, maxItems = dicotech_constants_1.DICOTECH_GET_PRODUCT_BATCH_SIZE) {
    if (items && items.length > maxItems) {
        throw new DicotechApiError(`Dicotech ${operation}: máximo ${maxItems} ítems por petición (207).`, { responseCode: 207 });
    }
}
/**
 * POST a /services/* con reintentos si Zegucom responde 214 (rate limit) o Retry-After.
 */
async function postDicotechService(path, requestBody, options) {
    const maxRetries = options?.maxRetries ?? dicotech_constants_1.DICOTECH_RATE_LIMIT_MAX_RETRIES;
    const operation = options?.operation ?? path;
    if (path.includes("get-product") || path.includes("get-product-sheet")) {
        const items = requestBody.items;
        if (Array.isArray(items)) {
            assertBatchSize(items, operation);
        }
    }
    if (path.includes("create-purchase")) {
        const order = requestBody.order;
        if (Array.isArray(order?.items)) {
            assertBatchSize(order.items, operation, dicotech_constants_1.DICOTECH_CREATE_PURCHASE_MAX_ITEMS);
        }
    }
    let lastError;
    for (let attempt = 0; attempt <= maxRetries; attempt++) {
        try {
            const rateLimitOp = await (0, dicotech_rate_limiter_util_1.acquireDicotechRateLimitSlot)(path, operation);
            (0, dicotech_logger_util_1.logDicotechApi)("request", operation, {
                path,
                attempt: attempt + 1,
                rateLimitOp,
                body: (0, dicotech_logger_util_1.sanitizeDicotechLogPayload)(requestBody),
            });
            const response = await dicotech_1.clientDico.post(path, requestBody);
            console.log(`[Dicotech API] Response for ${path}:`, JSON.stringify(response.data, null, 2));
            const payload = response.data
                ?.response;
            (0, dicotech_logger_util_1.logDicotechApi)("response", operation, {
                path,
                httpStatus: response.status,
                responseCode: payload?.response_code,
                result: payload?.result,
                data: (0, dicotech_logger_util_1.sanitizeDicotechLogPayload)(response.data),
            });
            if (payload?.response_code === 214 || payload?.result === false) {
                const code = Number(payload.response_code);
                if (code === 214) {
                    const retryAfter = parseRetryAfterSeconds(response.headers) ?? 5;
                    if (attempt < maxRetries) {
                        await sleep(retryAfter * 1000);
                        continue;
                    }
                    throw new DicotechApiError(String(payload.message ||
                        "Rate limit exceeded. Please slow down your requests."), { responseCode: 214, retryAfterSeconds: retryAfter });
                }
                if (code === 207) {
                    throw new DicotechApiError(String(payload.message), {
                        responseCode: 207,
                    });
                }
            }
            return response.data;
        }
        catch (error) {
            lastError = error;
            (0, dicotech_logger_util_1.logDicotechApi)("error", operation, {
                path,
                attempt: attempt + 1,
                error: error instanceof Error
                    ? error.message
                    : (0, dicotech_logger_util_1.sanitizeDicotechLogPayload)(error),
            });
            if (error instanceof DicotechApiError) {
                if (error.responseCode === 214 &&
                    attempt < maxRetries &&
                    error.retryAfterSeconds) {
                    await sleep(error.retryAfterSeconds * 1000);
                    continue;
                }
                throw error;
            }
            if (axios_1.default.isAxiosError(error)) {
                const payload = error.response?.data?.response;
                const code = Number(payload?.response_code);
                if (code === 214 && attempt < maxRetries) {
                    const retryAfter = parseRetryAfterSeconds(error.response?.headers) ?? 5;
                    await sleep(retryAfter * 1000);
                    continue;
                }
            }
            throw new DicotechApiError(formatDicotechHttpError(error), buildDicotechErrorOptions(error));
        }
    }
    throw new DicotechApiError(formatDicotechHttpError(lastError));
}
function buildDicotechErrorOptions(error) {
    if (!axios_1.default.isAxiosError(error)) {
        return undefined;
    }
    const options = {};
    if (error.response?.status !== undefined) {
        options.httpStatus = error.response.status;
    }
    const responseCode = Number(error.response?.data?.response?.response_code);
    if (Number.isFinite(responseCode)) {
        options.responseCode = responseCode;
    }
    const retryAfterSeconds = parseRetryAfterSeconds(error.response?.headers);
    if (retryAfterSeconds !== undefined) {
        options.retryAfterSeconds = retryAfterSeconds;
    }
    return Object.keys(options).length > 0 ? options : undefined;
}
/** Consulta existencia en lotes de hasta 50 (guía Zegucom). */
async function postDicotechGetProductBatched(items, extra) {
    const results = [];
    for (let i = 0; i < items.length; i += dicotech_constants_1.DICOTECH_GET_PRODUCT_BATCH_SIZE) {
        const batch = items.slice(i, i + dicotech_constants_1.DICOTECH_GET_PRODUCT_BATCH_SIZE);
        const data = await postDicotechService("/services/get-product", {
            ignore_message: true,
            items: batch,
            ...extra,
        }, { operation: "get-product" });
        const payload = data?.response;
        if (!payload?.result) {
            const responseCode = Number(payload?.response_code);
            throw new DicotechApiError(String(payload?.message || "No se pudo consultar existencia Dicotech."), Number.isFinite(responseCode) ? { responseCode } : undefined);
        }
        const rows = Array.isArray(payload.data) ? payload.data : [payload.data];
        for (let index = 0; index < rows.length; index++) {
            const requestItem = batch[index];
            if (!requestItem)
                continue;
            results.push({
                code: requestItem.code,
                store: requestItem.store,
                row: rows[index],
            });
        }
    }
    return results;
}
//# sourceMappingURL=dicotech-api.service.js.map