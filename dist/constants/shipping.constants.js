"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.DICOTECH_PROVIDER_ID = exports.TECHSMART_PROVIDER_ID = exports.PCINBOX_PROVIDER_ID = void 0;
exports.isCarrierShippingProvider = isCarrierShippingProvider;
exports.isPcinboxProvider = isPcinboxProvider;
exports.PCINBOX_PROVIDER_ID = 1;
exports.TECHSMART_PROVIDER_ID = 2;
exports.DICOTECH_PROVIDER_ID = 3;
/** TechSmart y Dicotech: sucursal + Paquete Express + Estafeta */
function isCarrierShippingProvider(providerId) {
    const id = Number(providerId);
    return id === exports.TECHSMART_PROVIDER_ID || id === exports.DICOTECH_PROVIDER_ID;
}
/** PCInBOX: sucursal + envío personalizado (León/zona) */
function isPcinboxProvider(providerId) {
    return Number(providerId) === exports.PCINBOX_PROVIDER_ID;
}
//# sourceMappingURL=shipping.constants.js.map