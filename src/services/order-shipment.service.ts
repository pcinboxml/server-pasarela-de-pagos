import { shipments_shipping_method } from "@prisma/client";
import { prisma } from "../db/prismaClient";
import {
  buildDeliveryGroupKey,
  isDigitalLicenseType,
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

export function resolveShipmentGroupingKey(params: {
  idProduct: number;
  storeId?: unknown;
  providerId: unknown;
  licenseType?: unknown;
  shippingMethod?: unknown;
}): string {
  const groupKey = buildCheckoutGroupKey(
    params.storeId,
    params.providerId,
    params.licenseType,
  );
  const isDigital =
    String(params.shippingMethod ?? "").toLowerCase() === "digital" ||
    isDigitalLicenseType(params.licenseType as string | null);
  if (isDigital) {
    return `${groupKey}::product:${params.idProduct}`;
  }
  return groupKey;
}

export function parseShipmentGroupingKey(key: string): {
  baseGroupKey: string;
  idProduct?: number;
} {
  const marker = "::product:";
  const markerIndex = key.indexOf(marker);
  if (markerIndex < 0) {
    return { baseGroupKey: key };
  }
  return {
    baseGroupKey: key.slice(0, markerIndex),
    idProduct: Number(key.slice(markerIndex + marker.length)),
  };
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
  idProduct?: number;
  storeId?: unknown;
  providerId?: unknown;
  licenseType?: unknown;
};

export type DbProductRow = {
  price: { toString(): string } | number | unknown;
  providerId: bigint | number;
  licenseType?: string | null;
};

export async function loadCheckoutProductMap(
  productIds: number[],
): Promise<Map<number, DbProductRow>> {
  const uniqueIds = [...new Set(productIds.map(Number).filter(Boolean))];
  if (!uniqueIds.length) return new Map();

  const rows = await prisma.products.findMany({
    where: { idProduct: { in: uniqueIds.map((id) => BigInt(id)) } },
    select: {
      idProduct: true,
      price: true,
      providerId: true,
      licenseType: true,
    },
  });

  return new Map(
    rows.map((row) => [
      Number(row.idProduct),
      {
        price: row.price,
        providerId: row.providerId,
        licenseType: row.licenseType,
      },
    ]),
  );
}

function resolveShipmentGroupingKeyForLine(
  item: {
    idProduct: number;
    storeId?: unknown;
    licenseType?: unknown;
  },
  dbProd: DbProductRow,
  purchaseGroups: PurchaseGroupEntry[],
): string {
  const purchaseEntry = findPurchaseEntryForProduct(purchaseGroups, {
    storeId: item.storeId,
    providerId: dbProd.providerId,
    licenseType: dbProd.licenseType ?? item.licenseType,
  });

  return resolveShipmentGroupingKey({
    idProduct: Number(item.idProduct),
    storeId: item.storeId,
    providerId: dbProd.providerId,
    licenseType: dbProd.licenseType ?? item.licenseType,
    shippingMethod: purchaseEntry?.data?.shipping_method,
  });
}

function findRepresentativeLineForShipmentKey(
  shipmentKey: string,
  dataProduct: ProductLine[],
  productMap: Map<number, DbProductRow>,
  purchaseGroups: PurchaseGroupEntry[],
): ProductLine | undefined {
  return dataProduct.find((item) => {
    const dbProd = productMap.get(Number(item.idProduct));
    if (!dbProd) return false;
    return (
      resolveShipmentGroupingKeyForLine(item, dbProd, purchaseGroups) ===
      shipmentKey
    );
  });
}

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
    groupKey: string;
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
    const purchaseEntry = findPurchaseEntryForProduct(purchaseGroups, item);
    const groupingKey = resolveShipmentGroupingKey({
      idProduct: Number(item.idProduct ?? 0),
      storeId: item.storeId,
      providerId: item.providerId,
      licenseType: item.licenseType,
      shippingMethod: purchaseEntry?.data?.shipping_method,
    });
    if (seenGroups.has(groupingKey)) continue;
    seenGroups.add(groupingKey);

    const costs = resolveShipmentCostsFromPurchaseData(purchaseEntry?.data);

    rows.push({
      orderId: Number(orderId),
      groupKey: groupingKey,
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

export async function createOrderSalesAndShipments(params: {
  orderId: number;
  userId: number;
  dataProduct: ProductLine[];
  productMap: Map<number, DbProductRow>;
  purchaseGroups: PurchaseGroupEntry[];
  resolveStoreId?: (item: ShipmentProductLine) => number | null;
}) {
  const {
    orderId,
    userId,
    dataProduct,
    productMap,
    purchaseGroups,
    resolveStoreId,
  } = params;

  const groupKeysInOrder: string[] = [];
  const seenGroupKeys = new Set<string>();

  for (const item of dataProduct) {
    const dbProd = productMap.get(Number(item.idProduct));
    if (!dbProd) {
      throw new Error(
        `Producto ${item.idProduct} no encontrado al crear ventas/envíos`,
      );
    }

    const shipmentKey = resolveShipmentGroupingKeyForLine(
      item,
      dbProd,
      purchaseGroups,
    );

    if (!seenGroupKeys.has(shipmentKey)) {
      seenGroupKeys.add(shipmentKey);
      groupKeysInOrder.push(shipmentKey);
    }
  }

  const shipmentIdByGroupKey = new Map<string, number>();

  await prisma.$transaction(async (tx) => {
    for (const shipmentKey of groupKeysInOrder) {
      const { baseGroupKey } = parseShipmentGroupingKey(shipmentKey);
      const purchase = purchaseGroups.find(
        (entry) => entry.groupKey === baseGroupKey,
      );
      const costs = resolveShipmentCostsFromPurchaseData(purchase?.data);
      const parsed = parseDeliveryGroupKey(baseGroupKey);
      const representative = findRepresentativeLineForShipmentKey(
        shipmentKey,
        dataProduct,
        productMap,
        purchaseGroups,
      );
      const representativeDbProd = representative
        ? productMap.get(Number(representative.idProduct))
        : null;

      const resolvedStoreId =
        resolveStoreId && representative && representativeDbProd
          ? resolveStoreId({
              idProduct: Number(representative.idProduct),
              storeId: representative.storeId,
              providerId: representativeDbProd.providerId,
              licenseType:
                representativeDbProd.licenseType ?? representative.licenseType,
            })
          : normalizeStoreId(
              parsed.storeId === "null" ? null : parsed.storeId,
            );

      const shipment = await tx.shipments.create({
        data: {
          orderId,
          groupKey: shipmentKey,
          addressId: resolveShipmentAddressId(purchase?.data?.idAddress),
          status: "procesando",
          storeId: resolvedStoreId,
          shipping_method: resolveShippingMethod(
            purchase?.data?.shipping_method,
          ),
          createdAt: new Date(),
          requireInsurance: costs.requireInsurance,
          shippingCost: costs.shippingCost,
          insuranceCost: costs.insuranceCost,
        },
      });

      shipmentIdByGroupKey.set(shipmentKey, Number(shipment.idShipment));
    }

    await tx.sales.createMany({
      data: dataProduct.map((item) => {
        const dbProd = productMap.get(Number(item.idProduct))!;
        const shipmentKey = resolveShipmentGroupingKeyForLine(
          item,
          dbProd,
          purchaseGroups,
        );
        const unitPrice = Number(item.price ?? dbProd.price);

        return {
          productId: Number(item.idProduct),
          orderId,
          userId,
          quantity: Number(item.quantity),
          total: unitPrice * Number(item.quantity),
          status: "pending" as const,
          shipmentId: shipmentIdByGroupKey.get(shipmentKey) ?? null,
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

export async function persistCheckoutSalesAndShipments(params: {
  orderId: number;
  userId: number;
  trustedProducts: Array<{
    idProduct: number | string;
    quantity: number | string;
    price?: number | string;
    storeId?: unknown;
    licenseType?: unknown;
    providerId?: unknown;
  }>;
  purchaseGroups: PurchaseGroupEntry[];
  resolveStoreId: (item: ShipmentProductLine) => number | null;
}) {
  const productMap = await loadCheckoutProductMap(
    params.trustedProducts.map((item) => Number(item.idProduct)),
  );

  return createOrderSalesAndShipments({
    orderId: params.orderId,
    userId: params.userId,
    dataProduct: params.trustedProducts.map((item) => ({
      idProduct: Number(item.idProduct),
      quantity: Number(item.quantity),
      price: Number(item.price),
      storeId: item.storeId,
      licenseType: item.licenseType,
    })),
    productMap,
    purchaseGroups: params.purchaseGroups,
    resolveStoreId: params.resolveStoreId,
  });
}
