"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.internalPathRateLimiter = exports.strictApiPathRateLimiter = exports.webhookPathRateLimiter = exports.internalRateLimiter = exports.webhookRateLimiter = exports.strictRateLimiter = exports.globalRateLimiter = void 0;
exports.applySecurityBaseline = applySecurityBaseline;
exports.securityHeadersMiddleware = securityHeadersMiddleware;
exports.blockMaliciousProbePaths = blockMaliciousProbePaths;
const http_rate_limiter_util_1 = require("../utils/http-rate-limiter.util");
const PROBE_PATTERNS = [
    "/.env",
    "/.git",
    "/wp-admin",
    "/wp-login",
    "/phpmyadmin",
    "/xmlrpc.php",
    "/vendor/phpunit",
    "/actuator",
    "/.aws",
    "/cgi-bin",
    "/shell",
];
exports.globalRateLimiter = new http_rate_limiter_util_1.HttpRateLimiter(Number(process.env.RATE_LIMIT_GLOBAL_MAX || 200), Number(process.env.RATE_LIMIT_GLOBAL_WINDOW_MS || 60_000), "global");
exports.strictRateLimiter = new http_rate_limiter_util_1.HttpRateLimiter(Number(process.env.RATE_LIMIT_STRICT_MAX || 40), Number(process.env.RATE_LIMIT_STRICT_WINDOW_MS || 60_000), "strict");
exports.webhookRateLimiter = new http_rate_limiter_util_1.HttpRateLimiter(Number(process.env.RATE_LIMIT_WEBHOOK_MAX || 300), Number(process.env.RATE_LIMIT_WEBHOOK_WINDOW_MS || 60_000), "webhook");
exports.internalRateLimiter = new http_rate_limiter_util_1.HttpRateLimiter(Number(process.env.RATE_LIMIT_INTERNAL_MAX || 60), Number(process.env.RATE_LIMIT_INTERNAL_WINDOW_MS || 60_000), "internal");
function applySecurityBaseline(app) {
    app.set("trust proxy", process.env.TRUST_PROXY === "false" ? false : 1);
    app.disable("x-powered-by");
}
function securityHeadersMiddleware(_req, res, next) {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("X-Frame-Options", "DENY");
    res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
    res.setHeader("X-DNS-Prefetch-Control", "off");
    res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
    res.removeHeader("X-Powered-By");
    next();
}
function blockMaliciousProbePaths(req, res, next) {
    const path = req.path.toLowerCase();
    if (path.includes("..")) {
        console.warn(`[security] Path traversal bloqueado: ${req.method} ${req.path} IP=${(0, http_rate_limiter_util_1.resolveClientIp)(req)}`);
        res.status(404).json({ ok: false, message: "Not found" });
        return;
    }
    if (PROBE_PATTERNS.some((pattern) => path.includes(pattern))) {
        console.warn(`[security] Probe bloqueado: ${req.method} ${req.path} IP=${(0, http_rate_limiter_util_1.resolveClientIp)(req)}`);
        res.status(404).json({ ok: false, message: "Not found" });
        return;
    }
    next();
}
exports.webhookPathRateLimiter = (0, http_rate_limiter_util_1.createPathPrefixRateLimiter)([
    "/api/v1/mercadopago/webhookmp",
    "/api/v1/openpay/webhookopenpay",
    "/api/v1/openpay/WebhookOpenPay",
], exports.webhookRateLimiter);
exports.strictApiPathRateLimiter = (0, http_rate_limiter_util_1.createPathPrefixRateLimiter)([
    "/api/v1/checkout",
    "/api/v1/openpay/generatelinkopenpay",
    "/api/v1/openpay/retrypaymentopenpay",
    "/api/v1/mercadopago/preferencepago",
    "/api/v1/orders/cancelorder",
    "/api/v1/orders/cancancelorder",
    "/api/v1/orders/admin/cancelorder",
    "/api/v1/orders/admin/cancancelorder",
    "/api/v1/orders/admin/retrydicotechpostpayment",
], exports.strictRateLimiter);
exports.internalPathRateLimiter = (0, http_rate_limiter_util_1.createPathPrefixRateLimiter)(["/api/v1/internal/"], exports.internalRateLimiter);
//# sourceMappingURL=security.middleware.js.map