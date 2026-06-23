"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.TECHSMART_CARRIER_GUIDE_METHODS = void 0;
exports.filterTechSmartSales = filterTechSmartSales;
exports.mapShippingMethodToPaqueteria = mapShippingMethodToPaqueteria;
exports.mapShippingMethodToPaqueteriaTMM = mapShippingMethodToPaqueteriaTMM;
exports.resolveFormaDeEntrega = resolveFormaDeEntrega;
exports.isPcinboxLocalDelivery = isPcinboxLocalDelivery;
exports.isPcinboxSucursalPickup = isPcinboxSucursalPickup;
exports.isSucursalShippingMethod = isSucursalShippingMethod;
exports.requiresCarrierGuideForShipment = requiresCarrierGuideForShipment;
exports.resolvePcinboxSucursalDeliveryAddress = resolvePcinboxSucursalDeliveryAddress;
exports.mapBranchToSucursal = mapBranchToSucursal;
exports.buildPedidoFromPcinboxOrder = buildPedidoFromPcinboxOrder;
const techsmart_constants_1 = require("../../constants/techsmart.constants");
const techsmart_logger_util_1 = require("../../utils/techsmart-logger.util");
const techsmart_service_1 = require("./techsmart.service");
const IVA_RATE = 0.16;
function roundMoney(value) {
    return value.toFixed(2);
}
function filterTechSmartSales(sales) {
    return sales.filter((sale) => Number(sale.products.providerId) === techsmart_constants_1.TECHSMART_PROVIDER_ID);
}
function mapShippingMethodToPaqueteria(shippingMethod) {
    switch (shippingMethod) {
        case "estafeta":
            return "ESTAFETA";
        case "paqueteexpress":
            return "PAQUETE EXPRESS";
        case "envioLeon":
            return "ENVIO LEON";
        default:
            return "OTRO";
    }
}
/** Valores permitidos en XSD c_Paqueteria (PaqueteriaTMM). */
function mapShippingMethodToPaqueteriaTMM(shippingMethod) {
    switch (String(shippingMethod || "").toLowerCase()) {
        case "estafeta":
            return "ESTAFETA_TARIMA";
        case "paqueteexpress":
            return "PAQUETEEXPRESS";
        default:
            return "OTRO";
    }
}
function resolveFormaDeEntrega(shippingMethod) {
    const method = String(shippingMethod || "").toLowerCase();
    if (method === "sucursal")
        return "MOSTRADOR";
    if (method === "envioleon")
        return "DOMICILIO_ZMG";
    return "PAQUETERIA";
}
function isPcinboxLocalDelivery(shippingMethod) {
    return String(shippingMethod || "").toLowerCase() === "envioleon";
}
function ensureRequiredAddressField(value, fallback = "-") {
    const normalized = String(value || "").trim();
    return normalized || fallback;
}
function isPcinboxSucursalPickup(shippingMethod) {
    return String(shippingMethod || "").toLowerCase() === "sucursal";
}
/** @deprecated Usar isPcinboxSucursalPickup */
function isSucursalShippingMethod(shippingMethod) {
    return isPcinboxSucursalPickup(shippingMethod);
}
exports.TECHSMART_CARRIER_GUIDE_METHODS = [
    "estafeta",
    "paqueteexpress",
];
/** Guía de paquetería solo aplica a envío a domicilio por carrier, no a recoger en PCInbox. */
function requiresCarrierGuideForShipment(shippingMethod) {
    const method = String(shippingMethod || "").toLowerCase();
    return exports.TECHSMART_CARRIER_GUIDE_METHODS.includes(method);
}
function resolvePcinboxSucursalDeliveryAddress() {
    return {
        street: process.env.PCINBOX_SUCURSAL_CALLE ||
            "Blvd. Juan Alonso de Torres Pte.",
        noExt: process.env.PCINBOX_SUCURSAL_NUM_EXT || "1917",
        noInt: process.env.PCINBOX_SUCURSAL_NUM_INT || "Local 1",
        cologne: process.env.PCINBOX_SUCURSAL_COLONIA || "Unión Comunitaria",
        city: process.env.PCINBOX_SUCURSAL_CIUDAD || "León",
        state: process.env.PCINBOX_SUCURSAL_ESTADO || "Guanajuato",
        postalCode: process.env.PCINBOX_SUCURSAL_CP || "37239",
        phone1: process.env.PCINBOX_SUCURSAL_TELEFONO || "0000000000",
    };
}
function mapBranchToSucursal(branchName, storeId) {
    /** Almacén TechSmart (GDL/CDMX), no la sucursal PCInbox donde recoge el cliente. */
    const normalized = String(branchName || storeId || "").toUpperCase();
    if (normalized.includes("CDMX") || normalized.includes("MEX")) {
        return "CDMX";
    }
    return process.env.TECHSMART_CVE_SUCURSAL_DEFAULT || "GDL";
}
function resolveUnitPrice(sale) {
    if (sale.total && sale.quantity) {
        return Number(sale.total) / Number(sale.quantity);
    }
    return Number(sale.products.price);
}
function resolveAddress(order) {
    const shipmentAddress = order.shipments.find((s) => s.addresses)?.addresses;
    const userAddress = order.users.addresses?.[0];
    return (shipmentAddress ||
        userAddress || {
        street: "",
        noExt: "",
        noInt: "",
        cologne: "",
        city: "",
        state: "",
        postalCode: "",
        phone1: "",
    });
}
function resolveShipment(order) {
    return (order.shipments.find((shipment) => shipment.addresses) ||
        order.shipments[0] || {
        trackingNumber: null,
        shipping_method: null,
        storeId: null,
        addresses: null,
    });
}
function buildPedidoFromPcinboxOrder(order, options = {}) {
    const techSmartSales = filterTechSmartSales(order.sales);
    if (techSmartSales.length === 0) {
        throw new techsmart_service_1.TechSmartValidationError(`La orden ${order.idOrder} no contiene productos del proveedor TechSmart (providerId ${techsmart_constants_1.TECHSMART_PROVIDER_ID})`);
    }
    const missingExt = techSmartSales.filter((sale) => !sale.products.idProductExt);
    if (missingExt.length > 0) {
        throw new techsmart_service_1.TechSmartValidationError(`Hay productos TechSmart sin idProductExt: ${missingExt.map((sale) => Number(sale.products.idProduct)).join(", ")}`);
    }
    const productos = techSmartSales.map((sale) => {
        const unitPrice = resolveUnitPrice(sale);
        return {
            CodProducto: String(sale.products.idProductExt),
            Cantidad: Number(sale.quantity || 1),
            Precio: roundMoney(unitPrice),
        };
    });
    const subTotal = productos.reduce((sum, item) => sum + Number(item.Precio) * Number(item.Cantidad), 0);
    const impuesto = subTotal * IVA_RATE;
    const total = subTotal + impuesto;
    const address = resolveAddress(order);
    const shipment = resolveShipment(order);
    const billing = order.users.billing?.[0];
    const contactName = `${order.users.name} ${order.users.lastname || ""}`.trim();
    const isPcinboxSucursal = isPcinboxSucursalPickup(shipment.shipping_method);
    const isLocalDelivery = isPcinboxLocalDelivery(shipment.shipping_method);
    const usesClientCarrier = !isPcinboxSucursal && !isLocalDelivery;
    const deliveryAddress = isPcinboxSucursal
        ? resolvePcinboxSucursalDeliveryAddress()
        : address;
    (0, techsmart_logger_util_1.logTechSmartService)("buildPedidoFromPcinboxOrder", "in", {
        idOrder: order.idOrder,
        techSmartSales: techSmartSales.length,
        shippingMethod: shipment.shipping_method,
        isPcinboxSucursal,
        cveSucursalTechSmart: options.cveSucursal || mapBranchToSucursal(null, shipment.storeId),
        options,
    });
    const pedido = {
        CveSucursal: options.cveSucursal || mapBranchToSucursal(null, shipment.storeId),
        CveDireccionEnvio: options.cveDireccionEnvio ||
            process.env.TECHSMART_CVE_DIRECCION_ENVIO ||
            "0",
        CveVendedor: options.cveVendedor || process.env.TECHSMART_CVE_VENDEDOR || "010",
        FormaDeEntrega: resolveFormaDeEntrega(shipment.shipping_method),
        NumOrdenCompra: options.numOrdenCompra || String(order.idOrder).padStart(16, "0"),
        SubTotalPedido: roundMoney(subTotal),
        Impuesto: roundMoney(impuesto),
        TotalPedido: roundMoney(total),
        Emisor: {
            RFC: billing?.rfc || process.env.TECHSMART_EMISOR_RFC || "RFC_PENDIENTE",
            CveCliente: process.env.CLIENT_WS_TECHSMART || "",
            RazonSocial: billing?.companyName ||
                process.env.TECHSMART_EMISOR_RAZON_SOCIAL ||
                "PCINBOX",
        },
        Productos: productos,
        InformacionEnvio: {
            TipoEntrega: "CLIENTE FINAL",
            PaqueteriaTMM: mapShippingMethodToPaqueteriaTMM(shipment.shipping_method),
            PaqueteriaCliente: usesClientCarrier ? "1" : "0",
            NombrePaqueteriaCliente: usesClientCarrier
                ? options.nombrePaqueteriaCliente ||
                    mapShippingMethodToPaqueteria(shipment.shipping_method)
                : "-",
            DomicilioEnvio: ensureRequiredAddressField(deliveryAddress.street, "SIN CALLE"),
            NumExterior: ensureRequiredAddressField(deliveryAddress.noExt, "S/N"),
            NumInterior: ensureRequiredAddressField(deliveryAddress.noInt, "-"),
            Colonia: ensureRequiredAddressField(deliveryAddress.cologne, "SIN COLONIA"),
            Telefono: ensureRequiredAddressField(deliveryAddress.phone1, "0000000000"),
            Ciudad: ensureRequiredAddressField(deliveryAddress.city, "SIN CIUDAD"),
            Estado: ensureRequiredAddressField(deliveryAddress.state, "SIN ESTADO"),
            NombreContacto: ensureRequiredAddressField(contactName, "CONTACTO PCINBOX"),
            EntreCalles: "-",
            ComentariosAdicionales: options.comentariosAdicionales ||
                (isPcinboxSucursal
                    ? `Recoger en sucursal PCInbox - Pedido PCInbox #${order.idOrder}`
                    : isLocalDelivery
                        ? `Envío local León/ZMG - Pedido PCInbox #${order.idOrder}`
                        : `Pedido PCInbox #${order.idOrder}`),
        },
        InformacionEmpaque: {
            TipoCinta: "Cinta TMM",
        },
    };
    (0, techsmart_logger_util_1.logTechSmartService)("buildPedidoFromPcinboxOrder", "out", {
        idOrder: order.idOrder,
        CveSucursal: pedido.CveSucursal,
        FormaDeEntrega: pedido.FormaDeEntrega,
        productos: pedido.Productos,
        TotalPedido: pedido.TotalPedido,
    });
    return pedido;
}
//# sourceMappingURL=order-pedido.mapper.js.map