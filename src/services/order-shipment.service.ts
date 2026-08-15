import { shipments_shipping_method } from "@prisma/client";
import { prisma } from "../db/prismaClient";
import { normalizeStoreId } from "./utils";

const SHIPPING_METHODS = new Set<string>(
  Object.values(shipments_shipping_method),
);

function resolveShippingMethod(
  value: unknown,
): shipments_shipping_method | null {
  if (value == null || value === "") {
    return null;
  }
  const method = String(value);
  return SHIPPING_METHODS.has(method)
    ? (method as shipments_shipping_method)
    : null;
}

export function buildCheckoutGroupKey(
  storeId: unknown,
  providerId: unknown,
): string {
  const normalizedStoreId =
    storeId == null || storeId === "" || String(storeId) === "null"
      ? "null"
      : String(storeId);

  return `${normalizedStoreId}-${Number(providerId)}`;
}

export type PurchaseLineData = {
  idAddress?: number | string | null;
  shipping_method?: string | null;
  seguroEnvio?: boolean;
  wantsInsurance?: string | null;
  costoEnvioProductByZone?: number | null;
  costoSeguroEnvio?: number | null;
};

export type PurchaseGroupEntry = {
  storeId: string;
  provider: string;
  data: PurchaseLineData;
};

export function parsePurchaseGroupEntries(
  dataPurchase: Record<string, unknown>,
): PurchaseGroupEntry[] {
  return Object.entries(dataPurchase).map(([rawKey, objData]) => {
    const keyParts = rawKey.split("-");
    return {
      storeId: keyParts[0] ?? "null",
      provider: keyParts[1] ?? "0",
      data: (objData ?? {}) as PurchaseLineData,
    };
  });
}

export function findPurchaseEntryForProduct(
  purchaseGroups: PurchaseGroupEntry[],
  item: { storeId?: unknown; providerId?: unknown },
): PurchaseGroupEntry | undefined {
  const targetKey = buildCheckoutGroupKey(item.storeId, item.providerId);
  return purchaseGroups.find(
    (entry) =>
      buildCheckoutGroupKey(entry.storeId, entry.provider) === targetKey,
  );
}

export function resolveShipmentCostsFromPurchaseData(
  data?: PurchaseLineData | null,
): {
  shippingCost: number;
  insuranceCost: number;
  requireInsurance: number;
} {
  const shippingCost =
    Math.round(Number(data?.costoEnvioProductByZone ?? 0) * 100) / 100;
  const insuranceCost =
    Math.round(Number(data?.costoSeguroEnvio ?? 0) * 100) / 100;
  const requireInsurance =
    data?.wantsInsurance === "si" ||
    data?.seguroEnvio === true ||
    insuranceCost > 0
      ? 1
      : 0;

  return { shippingCost, insuranceCost, requireInsurance };
}

function resolveShipmentAddressId(value: unknown): number | null {
  if (value == null || value === "" || value === 0 || value === "0") {
    return null;
  }
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

export type ShipmentProductLine = {
  storeId?: unknown;
  providerId?: unknown;
};

export function buildShipmentCreateRowsForProductLines(params: {
  orderId: number;
  products: ShipmentProductLine[];
  purchaseGroups: PurchaseGroupEntry[];
  resolveStoreId: (item: ShipmentProductLine) => number | null;
}) {
  const seenGroups = new Set<string>();
  const { orderId, products, purchaseGroups, resolveStoreId } = params;
  const rows: Array<{
    orderId: number;
    addressId: number | null;
    status: "procesando";
    storeId: number | null;
    shipping_method: shipments_shipping_method | null;
    createdAt: Date;
    requireInsurance: number;
    shippingCost: number;
    insuranceCost: number;
  }> = [];

  // Un shipment por bloque de /opciones-entrega (store + provider), no por producto.
  for (const item of products) {
    const groupKey = buildCheckoutGroupKey(item.storeId, item.providerId);
    if (seenGroups.has(groupKey)) continue;
    seenGroups.add(groupKey);

    const purchaseEntry = findPurchaseEntryForProduct(purchaseGroups, item);
    const costs = resolveShipmentCostsFromPurchaseData(purchaseEntry?.data);

    rows.push({
      orderId: Number(orderId),
      addressId: resolveShipmentAddressId(purchaseEntry?.data?.idAddress),
      status: "procesando",
      storeId: resolveStoreId(item),
      shipping_method: resolveShippingMethod(
        purchaseEntry?.data?.shipping_method,
      ),
      createdAt: new Date(),
      requireInsurance: costs.requireInsurance,
      shippingCost: costs.shippingCost,
      insuranceCost: costs.insuranceCost,
    });
  }

  return rows;
}

/** Claves de bloque en el orden en que aparecen los productos (únicas). */
export function listCheckoutGroupKeysInOrder(
  products: ShipmentProductLine[],
): string[] {
  const keys: string[] = [];
  const seen = new Set<string>();
  for (const item of products) {
    const key = buildCheckoutGroupKey(item.storeId, item.providerId);
    if (seen.has(key)) continue;
    seen.add(key);
    keys.push(key);
  }
  return keys;
}

type ProductLine = {
  idProduct: number;
  quantity: number;
  price?: number;
  storeId?: unknown;
};

type DbProductRow = {
  price: { toString(): string } | number | unknown;
  providerId: bigint | number;
};

export async function createOrderSalesAndShipments(params: {
  orderId: number;
  userId: number;
  dataProduct: ProductLine[];
  productMap: Map<number, DbProductRow>;
  purchaseGroups: PurchaseGroupEntry[];
}) {
  const { orderId, userId, dataProduct, productMap, purchaseGroups } = params;

  const groupKeysInOrder: string[] = [];
  const seenGroupKeys = new Set<string>();

  for (const item of dataProduct) {
    const dbProd = productMap.get(Number(item.idProduct));
    if (!dbProd) {
      throw new Error(
        `Producto ${item.idProduct} no encontrado al crear ventas/envíos`,
      );
    }

    const groupKey = buildCheckoutGroupKey(item.storeId, dbProd.providerId);
    if (!seenGroupKeys.has(groupKey)) {
      seenGroupKeys.add(groupKey);
      groupKeysInOrder.push(groupKey);
    }
  }

  const shipmentIdByGroupKey = new Map<string, number>();

  await prisma.$transaction(async (tx) => {
    for (const groupKey of groupKeysInOrder) {
      const purchase = purchaseGroups.find(
        (entry) =>
          buildCheckoutGroupKey(entry.storeId, entry.provider) === groupKey,
      );
      const costs = resolveShipmentCostsFromPurchaseData(purchase?.data);

      const storeToken = groupKey.split("-")[0] ?? "null";
      const shipment = await tx.shipments.create({
        data: {
          orderId,
          addressId: resolveShipmentAddressId(purchase?.data?.idAddress),
          status: "procesando",
          storeId: normalizeStoreId(storeToken === "null" ? null : storeToken),
          shipping_method: resolveShippingMethod(
            purchase?.data?.shipping_method,
          ),
          createdAt: new Date(),
          requireInsurance: costs.requireInsurance,
          shippingCost: costs.shippingCost,
          insuranceCost: costs.insuranceCost,
        },
      });

      shipmentIdByGroupKey.set(groupKey, Number(shipment.idShipment));
    }

    await tx.sales.createMany({
      data: dataProduct.map((item) => {
        const dbProd = productMap.get(Number(item.idProduct))!;
        const groupKey = buildCheckoutGroupKey(item.storeId, dbProd.providerId);
        const unitPrice = Number(dbProd.price);

        return {
          productId: Number(item.idProduct),
          orderId,
          userId,
          quantity: Number(item.quantity),
          total: unitPrice * Number(item.quantity),
          status: "pending" as const,
          shipmentId: shipmentIdByGroupKey.get(groupKey) ?? null,
        };
      }),
    });
  });

  const [shipments, sales] = await Promise.all([
    prisma.shipments.findMany({ where: { orderId } }),
    prisma.sales.findMany({ where: { orderId } }),
  ]);

  return { shipmentIdByGroupKey, shipments, sales };
}
