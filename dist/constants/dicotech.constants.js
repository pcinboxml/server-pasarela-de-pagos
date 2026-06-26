"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.DICOTECH_SUPPORT_EMAIL = exports.DICOTECH_DEFAULT_RATE_PER_MINUTE = exports.DICOTECH_SET_TRACKING_RATE_PER_HOUR = exports.DICOTECH_GET_PURCHASE_RATE_PER_MINUTE = exports.DICOTECH_CREATE_PURCHASE_RATE_PER_HOUR = exports.DICOTECH_GET_PRODUCT_SHEET_RATE_PER_MINUTE = exports.DICOTECH_GET_PRODUCT_RATE_PER_MINUTE = exports.DICOTECH_RATE_LIMIT_MAX_RETRIES = exports.DICOTECH_CREATE_PURCHASE_MAX_ITEMS = exports.DICOTECH_GET_PRODUCT_BATCH_SIZE = exports.DICOTECH_PROVIDER_ID = void 0;
var core_1 = require("@pcinbox/core");
Object.defineProperty(exports, "DICOTECH_PROVIDER_ID", { enumerable: true, get: function () { return core_1.DICOTECH_PROVIDER_ID; } });
/** Máximo de ítems por petición get-product / get-product-sheet (guía Zegucom). */
exports.DICOTECH_GET_PRODUCT_BATCH_SIZE = 50;
/** Máximo de líneas por create-purchase (misma regla de lote que consultas). */
exports.DICOTECH_CREATE_PURCHASE_MAX_ITEMS = 50;
/** Reintentos ante código 214 (rate limit). */
exports.DICOTECH_RATE_LIMIT_MAX_RETRIES = 5;
/** Límites de tasa documentados (Jun 2026). */
exports.DICOTECH_GET_PRODUCT_RATE_PER_MINUTE = 200;
exports.DICOTECH_GET_PRODUCT_SHEET_RATE_PER_MINUTE = 30;
exports.DICOTECH_CREATE_PURCHASE_RATE_PER_HOUR = 100;
exports.DICOTECH_GET_PURCHASE_RATE_PER_MINUTE = 30;
exports.DICOTECH_SET_TRACKING_RATE_PER_HOUR = 250;
exports.DICOTECH_DEFAULT_RATE_PER_MINUTE = 60;
/** Soporte whitelist IP: contactoapidp@zegucom.com.mx */
exports.DICOTECH_SUPPORT_EMAIL = "contactoapidp@zegucom.com.mx";
//# sourceMappingURL=dicotech.constants.js.map