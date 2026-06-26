"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.DICOTECH_PROVIDER_ID = exports.TECHSMART_PROVIDER_ID = exports.PCINBOX_PROVIDER_ID = void 0;
exports.isCarrierShippingProvider = isCarrierShippingProvider;
exports.isPcinboxProvider = isPcinboxProvider;
const core_1 = require("@pcinbox/core");
Object.defineProperty(exports, "DICOTECH_PROVIDER_ID", { enumerable: true, get: function () { return core_1.DICOTECH_PROVIDER_ID; } });
Object.defineProperty(exports, "PCINBOX_PROVIDER_ID", { enumerable: true, get: function () { return core_1.PCINBOX_PROVIDER_ID; } });
Object.defineProperty(exports, "TECHSMART_PROVIDER_ID", { enumerable: true, get: function () { return core_1.TECHSMART_PROVIDER_ID; } });
/** TechSmart y Dicotech: sucursal + Paquete Express + Estafeta */
function isCarrierShippingProvider(providerId) {
    const id = Number(providerId);
    return id === core_1.TECHSMART_PROVIDER_ID || id === core_1.DICOTECH_PROVIDER_ID;
}
/** PCInBOX: sucursal + envío personalizado (León/zona) */
function isPcinboxProvider(providerId) {
    return Number(providerId) === core_1.PCINBOX_PROVIDER_ID;
}
//# sourceMappingURL=shipping.constants.js.map