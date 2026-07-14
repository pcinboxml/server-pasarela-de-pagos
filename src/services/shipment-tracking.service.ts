import { prisma } from "../db/prismaClient";
import { TECHSMART_CARRIER_GUIDE_METHODS } from "./techsmart/order-pedido.mapper";
import { generateUniqueTrackingNumber } from "./utils";
import { logTechSmartService } from "../utils/techsmart-logger.util";

const CARRIER_METHODS = TECHSMART_CARRIER_GUIDE_METHODS as readonly string[];

function isCarrierShippingMethod(method: string | null | undefined): boolean {
  return CARRIER_METHODS.includes(String(method || "").toLowerCase());
}

export async function assignCarrierTrackingNumbersForOrder(idOrder: number) {
  logTechSmartService("assignCarrierTrackingNumbersForOrder", "in", { idOrder });

  const shipments = await prisma.shipments.findMany({
    where: { orderId: BigInt(idOrder) },
  });

  const assigned: Array<{
    idShipment: number;
    trackingNumber: string;
    created: boolean;
  }> = [];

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
    } else if (methodStr === "estafeta") {
      trackingLength = 22;
    }

    const trackingNumber = await generateUniqueTrackingNumber(prisma, trackingLength);
    await prisma.shipments.update({
      where: { idShipment: shipment.idShipment },
      data: { trackingNumber },
    });

    assigned.push({
      idShipment: Number(shipment.idShipment),
      trackingNumber,
      created: true,
    });
  }

  logTechSmartService("assignCarrierTrackingNumbersForOrder", "out", {
    idOrder,
    assigned,
  });

  return assigned;
}
