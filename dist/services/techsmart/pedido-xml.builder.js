"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.buildPedidoTMMXml = buildPedidoTMMXml;
const techsmart_constants_1 = require("../../constants/techsmart.constants");
function escapeXml(value) {
    return value
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&apos;");
}
function attr(name, value) {
    if (value === undefined || value === null || value === "") {
        return "";
    }
    return ` ${name}="${escapeXml(String(value))}"`;
}
function attrs(record) {
    return Object.entries(record)
        .map(([key, value]) => attr(key, value))
        .join("");
}
function buildPedidoTMMXml(pedido) {
    const fechaPedido = pedido.FechaPedido || new Date().toISOString().slice(0, 19);
    const totalPiezas = pedido.Productos.reduce((sum, item) => sum + Number(item.Cantidad), 0);
    const productosXml = pedido.Productos.map((producto) => `<pedido:Producto${attrs({
        Precio: producto.Precio,
        CodProducto: producto.CodProducto,
        Cantidad: producto.Cantidad,
    })}/>`).join("");
    const envio = pedido.InformacionEnvio;
    const empaque = pedido.InformacionEmpaque || { TipoCinta: "Cinta TMM" };
    return `<pedido:PedidoTMM xmlns:pedido="${techsmart_constants_1.TECHSMART_PEDIDO_NS}" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:schemaLocation="${techsmart_constants_1.TECHSMART_PEDIDO_NS} ${techsmart_constants_1.TECHSMART_PEDIDO_XSD_URL}"${attrs({
        Version: pedido.Version || "1.0",
        FechaPedido: fechaPedido,
        CveSucursal: pedido.CveSucursal,
        CveDireccionEnvio: pedido.CveDireccionEnvio ?? "0",
        CveVendedor: pedido.CveVendedor || "010",
        Moneda: pedido.Moneda || "1",
        UsoCFDi: pedido.UsoCFDi || "G01 - Adquisición de mercancias",
        FormaDePago: pedido.FormaDePago || "LC - Línea de crédito autorizada",
        FormaDePagoSAT: pedido.FormaDePagoSAT || "99 - POR DEFINIR",
        MetodoDePago: pedido.MetodoDePago || "PPD",
        FormaDeEntrega: pedido.FormaDeEntrega || "PAQUETERIA",
        NumOrdenCompra: pedido.NumOrdenCompra,
        SubTotalPedido: pedido.SubTotalPedido,
        Impuesto: pedido.Impuesto,
        TotalPedido: pedido.TotalPedido,
    })}>
<pedido:Emisor${attrs({
        RFC: pedido.Emisor.RFC,
        CveCliente: pedido.Emisor.CveCliente,
        RazonSocial: pedido.Emisor.RazonSocial,
    })}/>
<pedido:Productos TotalPiezas="${totalPiezas}" TotalPartidas="${pedido.Productos.length}">
${productosXml}
</pedido:Productos>
<pedido:InformacionEnvio${attrs({
        EnviarDocumentacion: envio.EnviarDocumentacion ?? "0",
        TipoEntrega: envio.TipoEntrega || "CLIENTE FINAL",
        PaqueteriaTMM: envio.PaqueteriaTMM || "OTRO",
        PaqueteriaCliente: envio.PaqueteriaCliente || "1",
        NombrePaqueteriaCliente: envio.NombrePaqueteriaCliente || "",
        DomicilioEnvio: envio.DomicilioEnvio,
        NumExterior: envio.NumExterior,
        NumInterior: envio.NumInterior || "-",
        Colonia: envio.Colonia,
        Telefono: envio.Telefono,
        Ciudad: envio.Ciudad,
        Estado: envio.Estado,
        NombreContacto: envio.NombreContacto,
        EntreCalles: envio.EntreCalles || "-",
        ComentariosAdicionales: envio.ComentariosAdicionales || "",
    })}/>
<pedido:InformacionEmpaque${attrs({
        TipoCinta: empaque.TipoCinta || "Cinta TMM",
    })}/>
</pedido:PedidoTMM>`;
}
//# sourceMappingURL=pedido-xml.builder.js.map