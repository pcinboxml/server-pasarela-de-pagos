const TECHSMART_SERVICE_TO_WS_METHOD: Record<string, string> = {
  crearPedido: "fnGeneraPedidoTMM",
  vincularGuiaPedido: "fnRelacionaPedidoGuia",
  consultarFacturaPedido: "fnFacturaPedido",
  testLogin: "fnLogin",
  obtenerDomiciliosEntrega: "fnMisDomiciliosEntrega",
  consultarExistenciaProducto: "fnExistenciaProducto",
  consultarExistenciaMultiple: "fnExistenciaProducto",
  enrichProductWithTechSmartWs: "fnExistenciaProducto",
  generarPedidoFromOrder:
    "fnGeneraPedidoTMM → fnRelacionaPedidoGuia → fnFacturaPedido",
  relacionarGuiaFromOrder: "fnRelacionaPedidoGuia",
  facturarPedidoFromOrder: "fnFacturaPedido",
  processTechSmartOrderAfterPayment:
    "fnGeneraPedidoTMM → fnRelacionaPedidoGuia → fnFacturaPedido",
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

function resolveWsMethodLabel(fn: string): string {
  return TECHSMART_SERVICE_TO_WS_METHOD[fn] ?? "(sin WS directo)";
}

export function sanitizeTechSmartLogParams(
  method: string,
  params: Record<string, string>,
): Record<string, string> {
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

export function logTechSmartWs(
  phase: "request" | "response" | "parsed" | "error",
  method: string,
  payload: unknown,
): void {
  const prefix = `[TechSmart WS][${method}][${phase}]`;
  if (phase === "error") {
    console.error(prefix, payload);
    return;
  }
  console.log(prefix, payload);
}

export function logTechSmartService(
  fn: string,
  phase: "in" | "out" | "error",
  data: unknown,
): void {
  const wsMethod = resolveWsMethodLabel(fn);
  const prefix = `[TechSmart service][${fn} → ${wsMethod}][${phase}]`;
  if (phase === "error") {
    console.error(prefix, data);
    return;
  }
  console.log(prefix, data);
}
