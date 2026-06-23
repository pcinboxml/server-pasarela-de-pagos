"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.TechSmartValidationError = exports.TechSmartWsError = void 0;
exports.validateTechSmartProducts = validateTechSmartProducts;
exports.crearPedido = crearPedido;
exports.vincularGuiaPedido = vincularGuiaPedido;
exports.consultarFacturaPedido = consultarFacturaPedido;
const prismaClient_1 = require("../../db/prismaClient");
const techsmart_constants_1 = require("../../constants/techsmart.constants");
const techsmart_client_1 = require("../../config/techsmart.client");
Object.defineProperty(exports, "TechSmartWsError", { enumerable: true, get: function () { return techsmart_client_1.TechSmartWsError; } });
const pedido_xml_builder_1 = require("./pedido-xml.builder");
const techsmart_logger_util_1 = require("../../utils/techsmart-logger.util");
const techsmart_proveedores_client_1 = require("./techsmart-proveedores.client");
class TechSmartValidationError extends Error {
    constructor(message) {
        super(message);
        this.name = "TechSmartValidationError";
    }
}
exports.TechSmartValidationError = TechSmartValidationError;
async function validateTechSmartProducts(idProducts) {
    if (!Array.isArray(idProducts) || idProducts.length === 0) {
        throw new TechSmartValidationError("Debes enviar al menos un idProduct de TechSmart");
    }
    const products = await prismaClient_1.prisma.products.findMany({
        where: {
            idProduct: { in: idProducts.map(Number) },
            providerId: techsmart_constants_1.TECHSMART_PROVIDER_ID,
            active: 1,
        },
        select: {
            idProduct: true,
            idProductExt: true,
            name: true,
            providerId: true,
        },
    });
    const foundIds = new Set(products.map((p) => Number(p.idProduct)));
    const missingIds = idProducts.filter((id) => !foundIds.has(Number(id)));
    if (missingIds.length > 0) {
        throw new TechSmartValidationError(`Los siguientes productos no pertenecen a TechSmart (providerId 2) o no existen: ${missingIds.join(", ")}`);
    }
    const withoutExt = products.filter((p) => !p.idProductExt);
    if (withoutExt.length > 0) {
        throw new TechSmartValidationError(`Los productos ${withoutExt.map((p) => Number(p.idProduct)).join(", ")} no tienen idProductExt`);
    }
    return products;
}
async function crearPedido(params) {
    if (params.idProducts?.length) {
        const products = await validateTechSmartProducts(params.idProducts);
        const allowedCodes = new Set(products.map((p) => String(p.idProductExt)));
        const pedidoProductos = params.pedido?.Productos ||
            extractProductosFromXml(params.xmlPedido || "");
        for (const item of pedidoProductos) {
            if (!allowedCodes.has(String(item.CodProducto))) {
                throw new TechSmartValidationError(`El CodProducto "${item.CodProducto}" no pertenece a los idProducts TechSmart enviados`);
            }
        }
    }
    const willDelegate = (0, techsmart_proveedores_client_1.canDelegateTechSmartToProveedores)(params.authUserId);
    (0, techsmart_logger_util_1.logTechSmartService)("crearPedido", "in", {
        idProducts: params.idProducts,
        delegate: willDelegate,
    });
    if (willDelegate) {
        if (!params.pedido) {
            throw new TechSmartValidationError("Debes enviar el objeto pedido para delegar a server-proveedores");
        }
        const data = await (0, techsmart_proveedores_client_1.postTechSmartToProveedores)("/generarPedidoTechSmart", {
            pedido: params.pedido,
            ...(params.idProducts?.length ? { idProducts: params.idProducts } : {}),
            ...(params.sessionId ? { sessionId: params.sessionId } : {}),
        }, Number(params.authUserId));
        const result = {
            folioPedido: String(data.folioPedido),
            xmlPedido: data.xmlPedido ?? "",
        };
        (0, techsmart_logger_util_1.logTechSmartService)("crearPedido", "out", { ...result, via: "server-proveedores" });
        return result;
    }
    const xmlPedido = params.xmlPedido || buildPedidoFromInput(params.pedido);
    if (!(0, techsmart_client_1.isTechSmartWsConfigured)()) {
        throw new techsmart_client_1.TechSmartWsError("[techsmart] Sin credenciales WS ni delegación a server-proveedores (authUserId requerido)", "CONFIG_ERROR");
    }
    const folioPedido = await (0, techsmart_client_1.generarPedidoTMM)(xmlPedido, params.sessionId);
    (0, techsmart_logger_util_1.logTechSmartService)("crearPedido", "out", { folioPedido });
    return { folioPedido, xmlPedido };
}
function resolveTechSmartCveCliente() {
    const cveCliente = (process.env.CLIENT_WS_TECHSMART || "").trim();
    if (!cveCliente) {
        throw new TechSmartValidationError("Falta CLIENT_WS_TECHSMART (CveCliente). Configúralo en server-pasarela-de-pagos o usa delegación a server-proveedores.");
    }
    return cveCliente;
}
function buildPedidoFromInput(pedido) {
    if (!pedido) {
        throw new TechSmartValidationError("Debes enviar xmlPedido o el objeto pedido en el body");
    }
    if (!pedido.Productos?.length) {
        throw new TechSmartValidationError("El pedido debe incluir al menos un producto TechSmart");
    }
    const defaultCliente = resolveTechSmartCveCliente();
    const pedidoNormalizado = {
        ...pedido,
        Emisor: {
            ...pedido.Emisor,
            CveCliente: pedido.Emisor.CveCliente?.trim() || defaultCliente,
        },
    };
    return (0, pedido_xml_builder_1.buildPedidoTMMXml)(pedidoNormalizado);
}
function extractProductosFromXml(xmlPedido) {
    const matches = [...xmlPedido.matchAll(/CodProducto="([^"]+)"/g)];
    return matches.map((match) => ({ CodProducto: match[1] || "" }));
}
async function vincularGuiaPedido(params) {
    (0, techsmart_logger_util_1.logTechSmartService)("vincularGuiaPedido", "in", {
        folioPedido: params.folioPedido,
        guiaPedido: params.guiaPedido,
        nombrePaqueteria: params.nombrePaqueteria,
        pdfLength: params.archivoPdfGuiaBase64.length,
    });
    if ((0, techsmart_proveedores_client_1.canDelegateTechSmartToProveedores)(params.authUserId)) {
        const data = await (0, techsmart_proveedores_client_1.postTechSmartToProveedores)("/relacionarGuiaPedidoTechSmart", {
            folioPedido: params.folioPedido,
            guiaPedido: params.guiaPedido,
            archivoPdfGuiaBase64: params.archivoPdfGuiaBase64,
            nombrePaqueteria: params.nombrePaqueteria,
            ...(params.sessionId ? { sessionId: params.sessionId } : {}),
        }, Number(params.authUserId));
        (0, techsmart_logger_util_1.logTechSmartService)("vincularGuiaPedido", "out", {
            result: data.result,
            via: "server-proveedores",
        });
        return { result: data.result };
    }
    const result = await (0, techsmart_client_1.relacionarPedidoGuia)({
        folioPedido: params.folioPedido,
        guiaPedido: params.guiaPedido,
        archivoPdfGuiaBase64: params.archivoPdfGuiaBase64,
        nombrePaqueteria: params.nombrePaqueteria,
    }, params.sessionId);
    (0, techsmart_logger_util_1.logTechSmartService)("vincularGuiaPedido", "out", { result });
    return { result };
}
async function consultarFacturaPedido(folioPedido, sessionId, authUserId) {
    (0, techsmart_logger_util_1.logTechSmartService)("consultarFacturaPedido", "in", { folioPedido });
    if ((0, techsmart_proveedores_client_1.canDelegateTechSmartToProveedores)(authUserId)) {
        const data = await (0, techsmart_proveedores_client_1.postTechSmartToProveedores)("/facturarPedidoTechSmart", {
            folioPedido,
            ...(sessionId ? { sessionId } : {}),
        }, Number(authUserId));
        (0, techsmart_logger_util_1.logTechSmartService)("consultarFacturaPedido", "out", {
            factura: data.factura,
            via: "server-proveedores",
        });
        return { factura: data.factura };
    }
    const factura = await (0, techsmart_client_1.facturarPedido)(folioPedido, sessionId);
    (0, techsmart_logger_util_1.logTechSmartService)("consultarFacturaPedido", "out", { factura });
    return { factura };
}
//# sourceMappingURL=techsmart.service.js.map