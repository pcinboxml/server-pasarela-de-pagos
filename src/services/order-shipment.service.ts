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

export type PurchaseGroupEntry = {
  storeId: string;
  provider: string;
  data: {
    idAddress?: number | string | null;
    shipping_method?: string | null;
    seguroEnvio?: boolean;
  };
};

export function parsePurchaseGroupEntries(
  dataPurchase: Record<string, unknown>,
): PurchaseGroupEntry[] {
  return Object.entries(dataPurchase).map(([rawKey, objData]) => {
    const keyParts = rawKey.split("-");
    return {
      storeId: keyParts[0] ?? "null",
      provider: keyParts[1] ?? "0",
      data: (objData ?? {}) as PurchaseGroupEntry["data"],
    };
  });
}

function resolveShipmentAddressId(value: unknown): number | null {
  if (value == null || value === "" || value === 0 || value === "0") {
    return null;
  }
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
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

      const storeToken = groupKey.split("-")[0] ?? "null";
      const shipment = await tx.shipments.create({
        data: {
          orderId,
          addressId: resolveShipmentAddressId(purchase?.data?.idAddress),
          status: "procesando",
          storeId: normalizeStoreId(storeToken === "null" ? null : storeToken),
          shipping_method: resolveShippingMethod(purchase?.data?.shipping_method),
          createdAt: new Date(),
          requireInsurance: purchase?.data?.seguroEnvio === true ? 1 : 0,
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
