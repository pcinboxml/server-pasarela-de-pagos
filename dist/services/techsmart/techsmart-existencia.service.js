"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.hasTechSmartWsCredentials = hasTechSmartWsCredentials;
exports.fetchTechSmartExistencia = fetchTechSmartExistencia;
const axios_1 = __importDefault(require("axios"));
const techsmart_client_1 = require("../../config/techsmart.client");
const techsmart_stock_util_1 = require("./techsmart-stock.util");
const techsmart_logger_util_1 = require("../../utils/techsmart-logger.util");
function buildDbExistenciaResult(idProductExt, stock, label) {
    return {
        Existencia: stock,
        Descripcion: label || idProductExt,
        source: "db_fallback",
    };
}
async function tryTechSmartDbStockFallback(idProductExt, options) {
    if (!options?.idProduct) {
        return null;
    }
    const dbStock = await (0, techsmart_stock_util_1.resolveTechSmartDbStock)(Number(options.idProduct), options.storeId ?? null);
    if (dbStock == null) {
        return null;
    }
    console.warn(`[techsmart] Usando stock BD (${dbStock}) para ${idProductExt} (idProduct ${options.idProduct}).`);
    return buildDbExistenciaResult(idProductExt, dbStock);
}
function hasTechSmartWsCredentials() {
    const usuario = process.env.CLIENT_WS_TECHSMART || "";
    const password = process.env.PASSWORD_WSTECHSMART ||
        process.env.PASSWORD_WS_TECHSMART ||
        "";
    return Boolean(usuario && password);
}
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
async function fetchTechSmartExistencia(idProductExt, options) {
    (0, techsmart_logger_util_1.logTechSmartService)("fetchTechSmartExistencia", "in", {
        idProductExt,
        idProduct: options?.idProduct,
        storeId: options?.storeId,
    });
    if (process.env.NODE_ENV === "local" && options?.idProduct) {
        const localStock = await tryTechSmartDbStockFallback(idProductExt, options);
        if (localStock) {
            (0, techsmart_logger_util_1.logTechSmartService)("fetchTechSmartExistencia", "out", localStock);
            return localStock;
        }
    }
    if (hasTechSmartWsCredentials()) {
        try {
            const existencia = await (0, techsmart_client_1.getExistenciaProducto)(idProductExt);
            const result = { ...existencia, source: "techsmart_ws" };
            (0, techsmart_logger_util_1.logTechSmartService)("fetchTechSmartExistencia", "out", result);
            return result;
        }
        catch (error) {
            const fallback = await tryTechSmartDbStockFallback(idProductExt, options);
            if (fallback) {
                (0, techsmart_logger_util_1.logTechSmartService)("fetchTechSmartExistencia", "out", fallback);
                return fallback;
            }
            (0, techsmart_logger_util_1.logTechSmartService)("fetchTechSmartExistencia", "error", error);
            throw error;
        }
    }
    const base = getProveedoresApiBase();
    const authHeader = options?.authHeader;
    if (!base || !authHeader) {
        const fallback = await tryTechSmartDbStockFallback(idProductExt, options);
        if (fallback) {
            return fallback;
        }
        throw new techsmart_client_1.TechSmartWsError("[techsmart] No configurado en pasarela. Agrega credenciales WS o BASE_URL_API_PROVEEDOR apuntando a server-proveedores.", "CONFIG_ERROR");
    }
    try {
        const resp = await axios_1.default.post(`${base}/getExistenciaProductTechSmart`, {
            ...(options?.idProduct ? { idProduct: options.idProduct } : {}),
            idProductExt,
        }, {
            headers: {
                Authorization: authHeader,
                "ngrok-skip-browser-warning": "true",
            },
            timeout: 20000,
        });
        const payload = resp.data?.data;
        const existencia = payload?.existencia;
        const stock = payload?.stock ??
            existencia?.Existencia ??
            existencia?.existencia;
        if (stock == null) {
            throw new techsmart_client_1.TechSmartWsError("Respuesta inválida de existencia TechSmart (server-proveedores).", "INVALID_RESPONSE");
        }
        const result = {
            Existencia: stock,
            Descripcion: existencia?.Descripcion ??
                payload?.name ??
                idProductExt,
            source: payload?.source === "db_fallback" ? "db_fallback" : "techsmart_ws",
        };
        (0, techsmart_logger_util_1.logTechSmartService)("fetchTechSmartExistencia", "out", {
            ...result,
            via: "server-proveedores",
        });
        return result;
    }
    catch (error) {
        const fallback = await tryTechSmartDbStockFallback(idProductExt, options);
        if (fallback) {
            (0, techsmart_logger_util_1.logTechSmartService)("fetchTechSmartExistencia", "out", fallback);
            return fallback;
        }
        if (error instanceof techsmart_client_1.TechSmartWsError) {
            (0, techsmart_logger_util_1.logTechSmartService)("fetchTechSmartExistencia", "error", error);
            throw error;
        }
        if (axios_1.default.isAxiosError(error)) {
            const status = error.response?.status;
            const apiMessage = error.response?.data?.message;
            const message = apiMessage ||
                (status
                    ? `server-proveedores respondió HTTP ${status}`
                    : error.message);
            throw new techsmart_client_1.TechSmartWsError(`No se pudo consultar existencia TechSmart vía server-proveedores: ${message}`, status === 401 ? "AUTH_ERROR" : "HTTP_ERROR");
        }
        throw error;
    }
}
//# sourceMappingURL=techsmart-existencia.service.js.map