"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.getProveedoresApiBase = getProveedoresApiBase;
exports.canDelegateTechSmartToProveedores = canDelegateTechSmartToProveedores;
exports.buildProveedoresServiceAuthHeader = buildProveedoresServiceAuthHeader;
exports.postTechSmartToProveedores = postTechSmartToProveedores;
const axios_1 = __importDefault(require("axios"));
const jsonwebtoken_1 = __importDefault(require("jsonwebtoken"));
const techsmart_client_1 = require("../../config/techsmart.client");
const techsmart_logger_util_1 = require("../../utils/techsmart-logger.util");
function getProveedoresApiBase() {
    const configured = process.env.BASE_URL_API_PROVEEDOR ||
        process.env.API_URL_PROVEEDOR ||
        "";
    if (configured) {
        return configured.replace(/\/$/, "");
    }
    if (process.env.NODE_ENV === "local") {
        return "http://localhost:8001/api/v1";
    }
    return "";
}
function canDelegateTechSmartToProveedores(authUserId) {
    return (Boolean(getProveedoresApiBase()) &&
        authUserId != null &&
        Number.isFinite(Number(authUserId)) &&
        Number(authUserId) > 0);
}
function buildProveedoresServiceAuthHeader(userId) {
    const secret = process.env.KEY_JWT || "";
    if (!secret) {
        throw new techsmart_client_1.TechSmartWsError("[techsmart] KEY_JWT no configurado en server-pasarela-de-pagos", "CONFIG_ERROR");
    }
    const token = jsonwebtoken_1.default.sign({ idUser: Number(userId) }, secret, {
        expiresIn: "10m",
    });
    return `Bearer ${token}`;
}
async function postTechSmartToProveedores(path, body, authUserId) {
    const base = getProveedoresApiBase();
    if (!base) {
        throw new techsmart_client_1.TechSmartWsError("[techsmart] BASE_URL_API_PROVEEDOR no configurado", "CONFIG_ERROR");
    }
    const url = `${base}${path.startsWith("/") ? path : `/${path}`}`;
    (0, techsmart_logger_util_1.logTechSmartService)("postTechSmartToProveedores", "in", {
        url,
        authUserId,
        bodyKeys: Object.keys(body),
    });
    try {
        const resp = await axios_1.default.post(url, body, {
            headers: {
                Authorization: buildProveedoresServiceAuthHeader(authUserId),
                "ngrok-skip-browser-warning": "true",
            },
            timeout: 90_000,
        });
        if (resp.data?.ok === false) {
            throw new techsmart_client_1.TechSmartWsError(String(resp.data?.message || "Error en server-proveedores TechSmart"), "HTTP_ERROR");
        }
        const data = resp.data?.data;
        (0, techsmart_logger_util_1.logTechSmartService)("postTechSmartToProveedores", "out", { url, ok: true });
        return data;
    }
    catch (error) {
        if (error instanceof techsmart_client_1.TechSmartWsError) {
            throw error;
        }
        if (axios_1.default.isAxiosError(error)) {
            const status = error.response?.status;
            const apiMessage = error.response?.data?.message;
            throw new techsmart_client_1.TechSmartWsError(apiMessage ||
                (status
                    ? `server-proveedores respondió HTTP ${status}`
                    : error.message), status === 401 ? "AUTH_ERROR" : "HTTP_ERROR");
        }
        throw error;
    }
}
//# sourceMappingURL=techsmart-proveedores.client.js.map