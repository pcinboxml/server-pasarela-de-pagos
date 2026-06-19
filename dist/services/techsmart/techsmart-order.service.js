"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.previewPedidoFromOrder = previewPedidoFromOrder;
exports.assignTrackingForTechSmartShipments = assignTrackingForTechSmartShipments;
exports.generarPedidoFromOrder = generarPedidoFromOrder;
exports.getTechsmartOrderStatus = getTechsmartOrderStatus;
const techsmart_constants_1 = require("../../constants/techsmart.constants");
const prismaClient_1 = require("../../db/prismaClient");
const techsmart_client_1 = require("../../config/techsmart.client");
const utils_1 = require("../utils");
const pedido_xml_builder_1 = require("./pedido-xml.builder");
const guide_pdf_service_1 = require("./guide-pdf.service");
const order_pedido_mapper_1 = require("./order-pedido.mapper");
const techsmart_service_1 = require("./techsmart.service");
const stock_validation_service_1 = require("./stock-validation.service");
const TERMINAL_PEDIDO_STATUSES = new Set(["sent", "guide_linked", "invoiced"]);
async function loadOrderForTechSmart(idOrder) {
    const order = await prismaClient_1.prisma.order.findFirst({
        where: {
            idOrder: Number(idOrder),
            active: 1,
        },
        include: {
            users: {
                include: {
                    addresses: true,
                    billing: true,
                },
            },
            sales: {
                include: {
                    products: true,
                },
            },
            shipments: {
                include: {
                    addresses: true,
                },
            },
            techsmart_orders: true,
        },
    });
    if (!order) {
        throw new techsmart_service_1.TechSmartValidationError(`Orden ${idOrder} no encontrada`);
    }
    return order;
}
async function upsertTechsmartOrderRecord(params) {
    return prismaClient_1.prisma.techsmart_orders.upsert({
        where: { idOrder: BigInt(params.idOrder) },
        create: {
            idOrder: BigInt(params.idOrder),
            folioPedido: params.folioPedido ?? null,
            xmlPedido: params.xmlPedido ?? null,
            guiaPedido: params.guiaPedido ?? null,
            nombrePaqueteria: params.nombrePaqueteria ?? null,
            folioFactura: params.folioFactura ?? null,
            fechaFactura: params.fechaFactura ?? null,
            plazoFactura: params.plazoFactura ?? null,
            status: params.status ?? "pending",
            wsError: params.wsError ?? null,
        },
        update: {
            ...(params.folioPedido !== undefined ? { folioPedido: params.folioPedido } : {}),
            ...(params.xmlPedido !== undefined ? { xmlPedido: params.xmlPedido } : {}),
            ...(params.guiaPedido !== undefined ? { guiaPedido: params.guiaPedido } : {}),
            ...(params.nombrePaqueteria !== undefined
                ? { nombrePaqueteria: params.nombrePaqueteria }
                : {}),
            ...(params.folioFactura !== undefined ? { folioFactura: params.folioFactura } : {}),
            ...(params.fechaFactura !== undefined ? { fechaFactura: params.fechaFactura } : {}),
            ...(params.plazoFactura !== undefined ? { plazoFactura: params.plazoFactura } : {}),
            ...(params.status !== undefined ? { status: params.status } : {}),
            ...(params.wsError !== undefined ? { wsError: params.wsError } : {}),
        },
    });
}
function serializeTechsmartOrder(record) {
    return {
        idTechsmartOrder: Number(record.idTechsmartOrder),
        idOrder: Number(record.idOrder),
        folioPedido: record.folioPedido,
        guiaPedido: record.guiaPedido,
        nombrePaqueteria: record.nombrePaqueteria,
        folioFactura: record.folioFactura,
        fechaFactura: record.fechaFactura,
        plazoFactura: record.plazoFactura,
        status: record.status,
        wsError: record.wsError,
        createdAt: record.createdAt,
        updatedAt: record.updatedAt,
    };
}
async function previewPedidoFromOrder(idOrder, options = {}) {
    const order = await loadOrderForTechSmart(idOrder);
    const pedido = (0, order_pedido_mapper_1.buildPedidoFromPcinboxOrder)(order, options);
    const xmlPedido = (0, pedido_xml_builder_1.buildPedidoTMMXml)(pedido);
    return {
        idOrder,
        pedido,
        xmlPedido,
        idProducts: order.sales
            .filter((sale) => Number(sale.products.providerId) === techsmart_constants_1.TECHSMART_PROVIDER_ID)
            .map((sale) => Number(sale.products.idProduct)),
    };
}
function shipmentNeedsTrackingNumber(shipment) {
    const method = String(shipment.shipping_method || "").toLowerCase();
    return Boolean(method && method !== "sucursal");
}
async function assignTrackingForTechSmartShipments(idOrder) {
    const order = await loadOrderForTechSmart(idOrder);
    const shipmentsToTrack = order.shipments.filter((shipment) => shipmentNeedsTrackingNumber(shipment) && !shipment.trackingNumber);
    if (shipmentsToTrack.length === 0) {
        return [];
    }
    const assigned = [];
    for (const shipment of shipmentsToTrack) {
        const trackingNumber = await (0, utils_1.generateUniqueTrackingNumber)(prismaClient_1.prisma);
        const nombrePaqueteria = (0, order_pedido_mapper_1.mapShippingMethodToPaqueteria)(shipment.shipping_method);
        await prismaClient_1.prisma.shipments.update({
            where: { idShipment: shipment.idShipment },
            data: { trackingNumber },
        });
        assigned.push({
            idShipment: Number(shipment.idShipment),
            trackingNumber,
            nombrePaqueteria,
        });
    }
    if (assigned.length > 0) {
        await upsertTechsmartOrderRecord({
            idOrder,
            guiaPedido: assigned[0].trackingNumber,
            nombrePaqueteria: assigned[0].nombrePaqueteria,
        });
    }
    return assigned;
}
async function linkGuidesAndInvoice(params) {
    if (params.trackingAssignments.length === 0) {
        const { factura } = await (0, techsmart_service_1.consultarFacturaPedido)(params.folioPedido, params.sessionId);
        const record = await upsertTechsmartOrderRecord({
            idOrder: params.idOrder,
            folioFactura: factura.FolioFactura,
            fechaFactura: factura.FechaFactura,
            plazoFactura: factura.PlazoFactura,
            status: "invoiced",
            wsError: null,
        });
        await prismaClient_1.prisma.sales.updateMany({
            where: { orderId: BigInt(params.idOrder) },
            data: { invoiceNumber: factura.FolioFactura },
        });
        return {
            factura,
            techsmartOrder: serializeTechsmartOrder(record),
            guideLinks: [],
        };
    }
    for (const assignment of params.trackingAssignments) {
        const pdfBase64 = (0, guide_pdf_service_1.generateShippingGuidePdfBase64)({
            trackingNumber: assignment.trackingNumber,
            orderId: params.idOrder,
            carrier: assignment.nombrePaqueteria,
            recipientName: params.recipientName,
        });
        await (0, techsmart_service_1.vincularGuiaPedido)({
            folioPedido: params.folioPedido,
            guiaPedido: assignment.trackingNumber,
            archivoPdfGuiaBase64: pdfBase64,
            nombrePaqueteria: assignment.nombrePaqueteria,
            sessionId: params.sessionId,
        });
    }
    await upsertTechsmartOrderRecord({
        idOrder: params.idOrder,
        guiaPedido: params.trackingAssignments[0].trackingNumber,
        nombrePaqueteria: params.trackingAssignments[0].nombrePaqueteria,
        status: "guide_linked",
        wsError: null,
    });
    await prismaClient_1.prisma.shipments.updateMany({
        where: {
            orderId: BigInt(params.idOrder),
            idShipment: {
                in: params.trackingAssignments.map((item) => BigInt(item.idShipment)),
            },
        },
        data: { status: "enviado" },
    });
    const { factura } = await (0, techsmart_service_1.consultarFacturaPedido)(params.folioPedido, params.sessionId);
    const record = await upsertTechsmartOrderRecord({
        idOrder: params.idOrder,
        folioFactura: factura.FolioFactura,
        fechaFactura: factura.FechaFactura,
        plazoFactura: factura.PlazoFactura,
        status: "invoiced",
        wsError: null,
    });
    await prismaClient_1.prisma.sales.updateMany({
        where: { orderId: BigInt(params.idOrder) },
        data: { invoiceNumber: factura.FolioFactura },
    });
    return {
        factura,
        techsmartOrder: serializeTechsmartOrder(record),
        guideLinks: params.trackingAssignments,
    };
}
async function generarPedidoFromOrder(idOrder, options = {}) {
    const order = await loadOrderForTechSmart(idOrder);
    const existingRecord = order.techsmart_orders;
    if (existingRecord?.status === "invoiced" &&
        existingRecord.folioPedido) {
        return {
            idOrder,
            skipped: true,
            folioPedido: existingRecord.folioPedido,
            techsmartOrder: serializeTechsmartOrder(existingRecord),
        };
    }
    const preview = await previewPedidoFromOrder(idOrder, options);
    if (preview.idProducts.length === 0) {
        return null;
    }
    if (options.sendToWs === false) {
        return preview;
    }
    const sessionId = options.sessionId || (await (0, techsmart_client_1.loginTechSmart)());
    let folioPedido = existingRecord?.folioPedido || null;
    try {
        if (!folioPedido || existingRecord?.status === "failed") {
            await (0, stock_validation_service_1.validateTechSmartStockForOrderSales)(order.sales);
            const result = await (0, techsmart_service_1.crearPedido)({
                pedido: preview.pedido,
                idProducts: preview.idProducts,
                sessionId,
            });
            folioPedido = String(result.folioPedido);
            await upsertTechsmartOrderRecord({
                idOrder,
                folioPedido,
                xmlPedido: result.xmlPedido,
                status: "sent",
                wsError: null,
            });
            await prismaClient_1.prisma.shipments.updateMany({
                where: { orderId: BigInt(idOrder) },
                data: { status: "procesando" },
            });
        }
        const trackingAssignments = await assignTrackingForTechSmartShipments(idOrder);
        const recipientName = `${order.users.name} ${order.users.lastname || ""}`.trim() || "CONTACTO PCINBOX";
        const fulfillment = await linkGuidesAndInvoice({
            idOrder,
            folioPedido: String(folioPedido),
            sessionId,
            trackingAssignments,
            recipientName,
        });
        return {
            idOrder,
            folioPedido,
            xmlPedido: existingRecord?.xmlPedido || preview.xmlPedido,
            pedido: preview.pedido,
            techsmartOrder: fulfillment.techsmartOrder,
            trackingAssignments,
            factura: fulfillment.factura,
            guideLinks: fulfillment.guideLinks,
        };
    }
    catch (error) {
        const message = error instanceof techsmart_client_1.TechSmartWsError
            ? error.message
            : error instanceof Error
                ? error.message
                : "Error al completar pedido TechSmart";
        await upsertTechsmartOrderRecord({
            idOrder,
            folioPedido,
            status: folioPedido ? "sent" : "failed",
            wsError: message,
        });
        throw error;
    }
}
async function getTechsmartOrderStatus(idOrder) {
    const order = await loadOrderForTechSmart(idOrder);
    return {
        idOrder,
        shipment: order.shipments[0]
            ? {
                idShipment: Number(order.shipments[0].idShipment),
                trackingNumber: order.shipments[0].trackingNumber,
                shipping_method: order.shipments[0].shipping_method,
                status: order.shipments[0].status,
            }
            : null,
        techsmartOrder: order.techsmart_orders
            ? serializeTechsmartOrder(order.techsmart_orders)
            : null,
        techSmartProducts: order.sales
            .filter((sale) => Number(sale.products.providerId) === techsmart_constants_1.TECHSMART_PROVIDER_ID)
            .map((sale) => ({
            idProduct: Number(sale.products.idProduct),
            idProductExt: sale.products.idProductExt,
            name: sale.products.name,
            quantity: sale.quantity,
        })),
    };
}
//# sourceMappingURL=techsmart-order.service.js.map