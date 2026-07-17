"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.assignCarrierTrackingNumbersForOrder = assignCarrierTrackingNumbersForOrder;
const prismaClient_1 = require("../db/prismaClient");
const order_pedido_mapper_1 = require("./techsmart/order-pedido.mapper");
const utils_1 = require("./utils");
const techsmart_logger_util_1 = require("../utils/techsmart-logger.util");
const CARRIER_METHODS = order_pedido_mapper_1.TECHSMART_CARRIER_GUIDE_METHODS;
function isCarrierShippingMethod(method) {
    return CARRIER_METHODS.includes(String(method || "").toLowerCase());
}
async function assignCarrierTrackingNumbersForOrder(idOrder) {
    (0, techsmart_logger_util_1.logTechSmartService)("assignCarrierTrackingNumbersForOrder", "in", { idOrder });
    const shipments = await prismaClient_1.prisma.shipments.findMany({
        where: { orderId: BigInt(idOrder) },
    });
    const assigned = [];
    for (const shipment of shipments) {
        if (!isCarrierShippingMethod(shipment.shipping_method)) {
            continue;
        }
        const existing = String(shipment.trackingNumber || "").trim();
        if (existing) {
            assigned.push({
                idShipment: Number(shipment.idShipment),
                trackingNumber: existing,
                created: false,
            });
            continue;
        }
        let trackingLength = 10;
        const methodStr = String(shipment.shipping_method || "").toLowerCase();
        if (methodStr === "paqueteexpress" || methodStr === "paquete express") {
            trackingLength = 12;
        }
        else if (methodStr === "estafeta") {
            trackingLength = 22;
        }
        const trackingNumber = await (0, utils_1.generateUniqueTrackingNumber)(prismaClient_1.prisma, trackingLength);
        await prismaClient_1.prisma.shipments.update({
            where: { idShipment: shipment.idShipment },
            data: { trackingNumber },
        });
        assigned.push({
            idShipment: Number(shipment.idShipment),
            trackingNumber,
            created: true,
        });
    }
    (0, techsmart_logger_util_1.logTechSmartService)("assignCarrierTrackingNumbersForOrder", "out", {
        idOrder,
        assigned,
    });
    return assigned;
}
//# sourceMappingURL=shipment-tracking.service.js.map