import { shipments_shipping_method } from "@prisma/client";
import { prisma } from "../db/prismaClient";
import {
  buildDeliveryGroupKey,
  parseDeliveryGroupKey,
} from "../utils/deliveryGroupKey";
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
  licenseType?: unknown,
): string {
  return buildDeliveryGroupKey({ storeId, providerId, licenseType });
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
  groupKey: string;
  storeId: string;
  provider: string;
  data: PurchaseLineData;
};

export function parsePurchaseGroupEntries(
  dataPurchase: Record<string, unknown>,
): PurchaseGroupEntry[] {
  return Object.entries(dataPurchase).map(([groupKey, objData]) => {
    const parsed = parseDeliveryGroupKey(groupKey);
    return {
      groupKey,
      storeId: parsed.storeId,
      provider: parsed.providerId,
      data: (objData ?? {}) as PurchaseLineData,
    };
  });
}

export function findPurchaseEntryForProduct(
  purchaseGroups: PurchaseGroupEntry[],
  item: { storeId?: unknown; providerId?: unknown; licenseType?: unknown },
): PurchaseGroupEntry | undefined {
  const targetKey = buildCheckoutGroupKey(
    item.storeId,
    item.providerId,
    item.licenseType,
  );
  return purchaseGroups.find((entry) => entry.groupKey === targetKey);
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
  licenseType?: unknown;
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

  for (const item of products) {
    const groupKey = buildCheckoutGroupKey(
      item.storeId,
      item.providerId,
      item.licenseType,
    );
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

export function listCheckoutGroupKeysInOrder(
  products: ShipmentProductLine[],
): string[] {
  const keys: string[] = [];
  const seen = new Set<string>();
  for (const item of products) {
    const key = buildCheckoutGroupKey(
      item.storeId,
      item.providerId,
      item.licenseType,
    );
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
  licenseType?: unknown;
};

type DbProductRow = {
  price: { toString(): string } | number | unknown;
  providerId: bigint | number;
  licenseType?: string | null;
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

    const groupKey = buildCheckoutGroupKey(
      item.storeId,
      dbProd.providerId,
      dbProd.licenseType ?? item.licenseType,
    );
    if (!seenGroupKeys.has(groupKey)) {
      seenGroupKeys.add(groupKey);
      groupKeysInOrder.push(groupKey);
    }
  }

  const shipmentIdByGroupKey = new Map<string, number>();

  await prisma.$transaction(async (tx) => {
    for (const groupKey of groupKeysInOrder) {
      const purchase = purchaseGroups.find(
        (entry) => entry.groupKey === groupKey,
      );
      const costs = resolveShipmentCostsFromPurchaseData(purchase?.data);
      const parsed = parseDeliveryGroupKey(groupKey);

      const shipment = await tx.shipments.create({
        data: {
          orderId,
          addressId: resolveShipmentAddressId(purchase?.data?.idAddress),
          status: "procesando",
          storeId: normalizeStoreId(
            parsed.storeId === "null" ? null : parsed.storeId,
          ),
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
        const groupKey = buildCheckoutGroupKey(
          item.storeId,
          dbProd.providerId,
          dbProd.licenseType ?? item.licenseType,
        );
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
