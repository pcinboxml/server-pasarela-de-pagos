import { customAlphabet } from "nanoid";
import { prisma } from "../db/prismaClient";

const COURIER_SHIPPING_METHODS = new Set(["paqueteexpress", "estafeta"]);

const TRACKING_LENGTH_BY_METHOD: Record<string, number> = {
  paqueteexpress: 12,
  estafeta: 22,
};

type ShipmentRow = {
  idShipment: bigint | number;
  storeId?: number | null;
  shipping_method?: string | null;
  trackingNumber?: string | null;
};

function normalizeShippingMethod(method?: string | null): string {
  return String(method ?? "").toLowerCase();
}

function getTrackingLength(shippingMethod: string): number {
  return TRACKING_LENGTH_BY_METHOD[normalizeShippingMethod(shippingMethod)] ?? 12;
}

function createNumericTrackingGenerator(length: number) {
  return customAlphabet("0123456789", length);
}

function isValidTrackingLength(
  shippingMethod: string,
  trackingNumber: string,
): boolean {
  const length = getTrackingLength(shippingMethod);
  return new RegExp(`^\\d{${length}}$`).test(trackingNumber);
}

function isUniqueConstraintError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code: string }).code === "P2002"
  );
}

function getCourierGroupKey(shipment: ShipmentRow): string | null {
  const method = normalizeShippingMethod(shipment.shipping_method);
  if (!COURIER_SHIPPING_METHODS.has(method)) return null;
  const storeId = shipment.storeId ?? 0;
  return `${storeId}:${method}`;
}

async function generateUniqueTrackingCandidate(
  db: any,
  shippingMethod: string,
): Promise<string> {
  const length = getTrackingLength(shippingMethod);
  const generateNumericTrackingId = createNumericTrackingGenerator(length);

  for (let attempt = 0; attempt < 40; attempt++) {
    const trackingNumber = generateNumericTrackingId();

    const existing = await db.shipments.findFirst({
      where: { trackingNumber },
      select: { idShipment: true },
    });
    if (!existing) return trackingNumber;
  }

  throw new Error("No se pudo generar un número de guía único");
}

async function applyTrackingNumberToShipments(
  db: any,
  shipmentIds: number[],
  trackingNumber: string,
  shippingMethod: string,
): Promise<void> {
  if (shipmentIds.length === 0) return;

  for (let attempt = 0; attempt < 40; attempt++) {
    try {
      await db.shipments.updateMany({
        where: { idShipment: { in: shipmentIds } },
        data: { trackingNumber },
      });
      return;
    } catch (error) {
      if (isUniqueConstraintError(error)) {
        trackingNumber = await generateUniqueTrackingCandidate(db, shippingMethod);
        continue;
      }
      throw error;
    }
  }

  throw new Error("No se pudo asignar un número de guía único");
}

function groupCourierShipments(shipments: ShipmentRow[]): Map<string, ShipmentRow[]> {
  const groups = new Map<string, ShipmentRow[]>();

  for (const shipment of shipments) {
    const key = getCourierGroupKey(shipment);
    if (!key) continue;

    const list = groups.get(key) ?? [];
    list.push(shipment);
    groups.set(key, list);
  }

  return groups;
}

export async function assignCourierTrackingNumbersForOrder(
  orderId: number,
  tx?: any,
): Promise<string[]> {
  const db = tx ?? prisma;
  const assigned = new Set<string>();

  const shipments = await db.shipments.findMany({
    where: { orderId },
    orderBy: { idShipment: "asc" },
  });

  const groups = groupCourierShipments(shipments);

  for (const groupShipments of groups.values()) {
    const sorted = [...groupShipments].sort(
      (a, b) => Number(a.idShipment) - Number(b.idShipment),
    );

    const shippingMethod = normalizeShippingMethod(sorted[0]?.shipping_method);

    const existingTracking = sorted
      .map((shipment) => String(shipment.trackingNumber ?? "").trim())
      .find(
        (tracking) =>
          Boolean(tracking) && isValidTrackingLength(shippingMethod, tracking),
      );

    const trackingNumber =
      existingTracking ??
      (await generateUniqueTrackingCandidate(db, shippingMethod));

    const shipmentIdsToSync = sorted
      .filter(
        (shipment) =>
          String(shipment.trackingNumber ?? "").trim() !== trackingNumber,
      )
      .map((shipment) => Number(shipment.idShipment));

    await applyTrackingNumberToShipments(
      db,
      shipmentIdsToSync,
      trackingNumber,
      shippingMethod,
    );
    assigned.add(trackingNumber);
  }

  return [...assigned];
}
