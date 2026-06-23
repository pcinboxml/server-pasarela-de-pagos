"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.sanitizeTechSmartLogParams = sanitizeTechSmartLogParams;
exports.logTechSmartWs = logTechSmartWs;
exports.logTechSmartService = logTechSmartService;
const TECHSMART_SERVICE_TO_WS_METHOD = {
    crearPedido: "fnGeneraPedidoTMM",
    vincularGuiaPedido: "fnRelacionaPedidoGuia",
    consultarFacturaPedido: "fnFacturaPedido",
    testLogin: "fnLogin",
    obtenerDomiciliosEntrega: "fnMisDomiciliosEntrega",
    consultarExistenciaProducto: "fnExistenciaProducto",
    consultarExistenciaMultiple: "fnExistenciaProducto",
    enrichProductWithTechSmartWs: "fnExistenciaProducto",
    generarPedidoFromOrder: "fnGeneraPedidoTMM → fnRelacionaPedidoGuia → fnFacturaPedido",
    relacionarGuiaFromOrder: "fnRelacionaPedidoGuia",
    facturarPedidoFromOrder: "fnFacturaPedido",
    processTechSmartOrderAfterPayment: "fnGeneraPedidoTMM → fnRelacionaPedidoGuia → fnFacturaPedido",
    postTechSmartToProveedores: "HTTP server-proveedores",
    fetchTechSmartExistencia: "fnExistenciaProducto",
    validateTechSmartStockForCheckoutItems: "fnExistenciaProducto",
    validateTechSmartStockForOrderSales: "fnExistenciaProducto",
    validateTechSmartBranchesForCheckoutItems: "(local)",
    assignTrackingForTechSmartShipments: "(local)",
    assignCarrierTrackingNumbersForOrder: "(local)",
    previewPedidoFromOrder: "(local)",
    buildPedidoFromPcinboxOrder: "(local)",
    getTechsmartOrderStatus: "(local/DB)",
    resolveTechSmartDbStock: "(local/DB)",
    "controller.testTechSmartLogin": "fnLogin",
    "controller.getExistenciaProductTechSmart": "fnExistenciaProducto",
    "controller.getExistenciaProductsTechSmart": "fnExistenciaProducto",
    "controller.getDomiciliosEntregaTechSmart": "fnMisDomiciliosEntrega",
    "controller.generarPedidoTechSmart": "fnGeneraPedidoTMM",
    "controller.relacionarGuiaPedidoTechSmart": "fnRelacionaPedidoGuia",
    "controller.facturarPedidoTechSmart": "fnFacturaPedido",
    "controller.previewPedidoOrdenTechSmart": "(local)",
    "controller.generarPedidoOrdenTechSmart": "fnGeneraPedidoTMM",
    "controller.relacionarGuiaOrdenTechSmart": "fnRelacionaPedidoGuia",
    "controller.facturarPedidoOrdenTechSmart": "fnFacturaPedido",
    "controller.getEstadoOrdenTechSmart": "(local/DB)",
};
function resolveWsMethodLabel(fn) {
    return TECHSMART_SERVICE_TO_WS_METHOD[fn] ?? "(sin WS directo)";
}
function sanitizeTechSmartLogParams(method, params) {
    const sanitized = { ...params };
    if (method === "fnLogin" && sanitized.vchPassword) {
        sanitized.vchPassword = "***";
    }
    if (sanitized.binArchivoPdfGuia) {
        sanitized.binArchivoPdfGuia = `[base64 ${sanitized.binArchivoPdfGuia.length} chars]`;
    }
    if (sanitized.vchXMLPedido) {
        const xml = sanitized.vchXMLPedido;
        sanitized.vchXMLPedido = `[xml ${xml.length} chars] ${xml.slice(0, 300)}${xml.length > 300 ? "..." : ""}`;
    }
    if (sanitized.vchIdSesion) {
        sanitized.vchIdSesion = `${sanitized.vchIdSesion.slice(0, 8)}...`;
    }
    if (sanitized.idSesion) {
        sanitized.idSesion = `${sanitized.idSesion.slice(0, 8)}...`;
    }
    return sanitized;
}
function logTechSmartWs(phase, method, payload) {
    const prefix = `[TechSmart WS][${method}][${phase}]`;
    if (phase === "error") {
        console.error(prefix, payload);
        return;
    }
    console.log(prefix, payload);
}
function logTechSmartService(fn, phase, data) {
    const wsMethod = resolveWsMethodLabel(fn);
    const prefix = `[TechSmart service][${fn} → ${wsMethod}][${phase}]`;
    if (phase === "error") {
        console.error(prefix, data);
        return;
    }
    console.log(prefix, data);
}
//# sourceMappingURL=techsmart-logger.util.js.map