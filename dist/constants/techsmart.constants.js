"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.TECHSMART_HOME_DELIVERY_METHODS = exports.TECHSMART_WS_TIMEOUT_MS = exports.TECHSMART_SOAP_NAMESPACE = exports.TECHSMART_PEDIDO_XSD_URL = exports.TECHSMART_PEDIDO_NS = exports.TECHSMART_WS_DEFAULT_URL = exports.TECHSMART_WEB_SERVICE_BRANCH_NAMES = exports.TECHSMART_DISABLED_BRANCH_NAMES = exports.TECHSMART_BRANCH_NAMES = exports.TECHSMART_PROVIDER_ID = void 0;
exports.normalizeBranchName = normalizeBranchName;
exports.isTechSmartBranchDisabled = isTechSmartBranchDisabled;
exports.usesTechSmartWebService = usesTechSmartWebService;
var core_1 = require("@pcinbox/core");
Object.defineProperty(exports, "TECHSMART_PROVIDER_ID", { enumerable: true, get: function () { return core_1.TECHSMART_PROVIDER_ID; } });
/** Sucursales TechSmart habilitadas para checkout. */
exports.TECHSMART_BRANCH_NAMES = ["GDL", "CDMX"];
/** Sucursales TechSmart no disponibles para compra. */
exports.TECHSMART_DISABLED_BRANCH_NAMES = [];
/** Ninguna sucursal TechSmart usa el webservice (stock y pedido son locales). */
exports.TECHSMART_WEB_SERVICE_BRANCH_NAMES = [];
function normalizeBranchName(name) {
    return String(name || "").trim().toUpperCase();
}
function isTechSmartBranchDisabled(branchName) {
    return exports.TECHSMART_DISABLED_BRANCH_NAMES.includes(normalizeBranchName(branchName));
}
/** GDL y CDMX: stock en BD, recoger en PCinBOX-León; no webservice. */
function usesTechSmartWebService(branchName) {
    return exports.TECHSMART_WEB_SERVICE_BRANCH_NAMES.includes(normalizeBranchName(branchName));
}
exports.TECHSMART_WS_DEFAULT_URL = "https://www.techsmart.com.mx/wsTechsmart_TMM_DEV/wsdl/Consultas.php";
exports.TECHSMART_PEDIDO_NS = "http://www.techsmart.com.mx/wsPedidos_TMM";
exports.TECHSMART_PEDIDO_XSD_URL = "http://www.techsmart.com.mx/wsPedidos_TMM/PedidosTMM.xsd";
exports.TECHSMART_SOAP_NAMESPACE = "urn:Consultas";
exports.TECHSMART_WS_TIMEOUT_MS = 30000;
exports.TECHSMART_HOME_DELIVERY_METHODS = [
    "estafeta",
    "paqueteexpress",
];
//# sourceMappingURL=techsmart.constants.js.map