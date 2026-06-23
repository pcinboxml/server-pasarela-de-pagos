"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.getDicotechBranches = exports.clientDico = void 0;
const axios_1 = __importDefault(require("axios"));
const dotenv_1 = __importDefault(require("dotenv"));
const envFile = process.env.NODE_ENV === "local" ? ".env.local" : ".env.prod";
dotenv_1.default.config({ path: envFile });
/**
 * IP de salida fija para whitelist Zegucom.
 * En Heroku (IPs dinámicas) usa QuotaGuard Static o Fixie:
 *   DICOTECH_HTTPS_PROXY / QUOTAGUARDSTATIC_URL / FIXIE_URL
 * En local: registra tu IP pública (curl ifconfig.me) en contactoapidp@zegucom.com.mx
 */
function resolveDicotechProxy() {
    const proxyUrl = process.env.DICOTECH_HTTPS_PROXY ||
        process.env.QUOTAGUARDSTATIC_URL ||
        process.env.FIXIE_URL;
    if (!proxyUrl) {
        return undefined;
    }
    try {
        const url = new URL(proxyUrl);
        const port = url.port !== ""
            ? Number(url.port)
            : url.protocol === "https:"
                ? 443
                : 1080;
        const config = {
            host: url.hostname,
            port,
        };
        if (url.username) {
            config.auth = {
                username: decodeURIComponent(url.username),
                password: decodeURIComponent(url.password),
            };
        }
        return config;
    }
    catch {
        console.warn("[dicotech] Proxy inválido en DICOTECH_HTTPS_PROXY / QUOTAGUARDSTATIC_URL");
        return undefined;
    }
}
const dicotechProxy = resolveDicotechProxy();
exports.clientDico = axios_1.default.create({
    baseURL: process.env?.BASE_URL_API_DICOTECH || "",
    headers: {
        "Content-Type": "application/json",
    },
    ...(dicotechProxy !== undefined ? { proxy: dicotechProxy } : {}),
    timeout: Number(process.env.DICOTECH_HTTP_TIMEOUT_MS || 30_000),
});
exports.clientDico.interceptors.request.use((config) => {
    if (config.data) {
        config.data = {
            headers: {
                auth: {
                    user_key: Number(process.env.CLAVE_DICOTECH),
                    password: process.env.PASSWORD_DICOTECH,
                },
            },
            request: config.data,
        };
    }
    return config;
});
var branches_service_1 = require("../services/branches.service");
Object.defineProperty(exports, "getDicotechBranches", { enumerable: true, get: function () { return branches_service_1.getDicotechBranches; } });
//# sourceMappingURL=dicotech.js.map