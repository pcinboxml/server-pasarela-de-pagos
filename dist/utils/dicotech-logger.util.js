"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.sanitizeDicotechLogPayload = sanitizeDicotechLogPayload;
exports.logDicotechApi = logDicotechApi;
exports.logDicotechService = logDicotechService;
const DICOTECH_SERVICE_TO_API = {
    postDicotechService: "Zegucom HTTP",
    postDicotechGetProductBatched: "POST /services/get-product",
    validateDicotechStockForCheckoutItems: "POST /services/get-product",
    validateDicotechStockForOrderSales: "POST /services/get-product",
    buildDicotechPurchaseItems: "(local)",
    createDicotechPurchasesForOrder: "POST /services/create-purchase",
    syncDicotechCarrierTrackingBatch: "POST /services/set-tracking",
    fulfillDicotechOrderFromSales: "create-purchase → set-tracking",
    processDicotechOrderAfterPayment: "create-purchase → set-tracking",
    retryDicotechPostPayment: "admin retry create-purchase → set-tracking",
    syncTrackingForExistingDicotechPurchases: "POST /services/set-tracking (retry)",
};
function resolveApiLabel(fn) {
    return DICOTECH_SERVICE_TO_API[fn] ?? "(Zegucom API)";
}
function sanitizeTrackingPayload(value) {
    if (!value || typeof value !== "object") {
        return value;
    }
    if (Array.isArray(value)) {
        return value.map(sanitizeTrackingPayload);
    }
    const record = value;
    const out = {};
    for (const [key, val] of Object.entries(record)) {
        if (key === "base64_pdf" || key === "global_b64_pdf") {
            const str = String(val ?? "");
            out[key] =
                str === "0" || !str
                    ? str
                    : `[base64 ${str.length} chars]`;
            continue;
        }
        if (key === "password" || key === "user_key") {
            out[key] = key === "password" ? "***" : val;
            continue;
        }
        out[key] = sanitizeTrackingPayload(val);
    }
    return out;
}
function sanitizeDicotechLogPayload(data) {
    return sanitizeTrackingPayload(data);
}
function logDicotechApi(phase, operation, payload) {
    const prefix = `[Dicotech API][${operation}][${phase}]`;
    const sanitized = sanitizeDicotechLogPayload(payload);
    if (phase === "error") {
        console.error(prefix, sanitized);
        return;
    }
    console.log(prefix, sanitized);
}
function logDicotechService(fn, phase, data) {
    const api = resolveApiLabel(fn);
    const prefix = `[Dicotech service][${fn} → ${api}][${phase}]`;
    const sanitized = sanitizeDicotechLogPayload(data);
    if (phase === "error") {
        console.error(prefix, sanitized);
        return;
    }
    console.log(prefix, sanitized);
}
//# sourceMappingURL=dicotech-logger.util.js.map