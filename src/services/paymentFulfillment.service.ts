import { normalizeStoreId } from "./utils";
import { parseShipmentGroupingKey } from "./order-shipment.service";
import { buildDeliveryGroupKey } from "../utils/deliveryGroupKey";



export type SaleWithShipment = {

  idSale: bigint | number;

  productId: bigint | number;

  quantity: number | null;

  status?: string | null;

  shipmentId?: bigint | number | null;

  shipments?: {

    idShipment?: bigint | number;

    storeId?: number | null;

    groupKey?: string | null;

  } | null;

};



export async function loadOrderSalesWithShipments(

  tx: any,

  orderId: number,

): Promise<SaleWithShipment[]> {

  return tx.sales.findMany({

    where: { orderId },

    orderBy: { idSale: "asc" },

    include: { shipments: true },

  });

}



export async function linkSalesToShipments(tx: any, orderId: number) {

  const sales = await tx.sales.findMany({

    where: { orderId, shipmentId: null },

    orderBy: { idSale: "asc" },

    include: {

      products: { select: { providerId: true, licenseType: true } },

    },

  });



  if (sales.length === 0) return;



  const shipments = await tx.shipments.findMany({

    where: { orderId },

    orderBy: { idShipment: "asc" },

  });



  if (shipments.length === 0) return;



  if (shipments.length === 1) {

    const shipmentId = Number(shipments[0].idShipment);

    for (const sale of sales) {

      await tx.sales.update({

        where: { idSale: Number(sale.idSale) },

        data: { shipmentId },

      });

    }

    return;

  }



  const shipmentByGroupKey = new Map<string, number>();

  for (const shipment of shipments) {

    const groupKey = String(shipment.groupKey ?? "").trim();

    if (groupKey) {

      shipmentByGroupKey.set(groupKey, Number(shipment.idShipment));

    }

  }



  if (shipmentByGroupKey.size === 0) {

    return;

  }



  const userId = sales[0]?.userId;

  const cart = userId

    ? await tx.carts.findFirst({ where: { userId: BigInt(userId) } })

    : null;

  const cartItems = cart

    ? await (tx.cart_items || tx.cartItems).findMany({

        where: {

          carId: cart.idCart,

          productId: { in: sales.map((sale: any) => Number(sale.productId)) },

        },

      })

    : [];



  for (const sale of sales) {

    const productId = Number(sale.productId);

    const cartItem = cartItems.find(

      (item: { productId: bigint | number }) =>

        Number(item.productId) === productId,

    );

    const storeId = cartItem?.storeId ?? null;

    const providerId = sale.products?.providerId;

    const licenseType = sale.products?.licenseType ?? null;



    const digitalKey = [...shipmentByGroupKey.keys()].find((key) =>

      key.endsWith(`::product:${productId}`),

    );

    if (digitalKey) {

      await tx.sales.update({

        where: { idSale: Number(sale.idSale) },

        data: { shipmentId: shipmentByGroupKey.get(digitalKey)! },

      });

      continue;

    }



    const matchingShipment = shipments.find((shipment: any) => {

      const groupKey = String(shipment.groupKey ?? "").trim();

      if (!groupKey || groupKey.includes("::product:")) return false;

      const { baseGroupKey } = parseShipmentGroupingKey(groupKey);

      const expectedKey = buildDeliveryGroupKey({

        storeId,

        providerId,

        licenseType,

      });

      return baseGroupKey === expectedKey;

    });



    if (matchingShipment) {

      await tx.sales.update({

        where: { idSale: Number(sale.idSale) },

        data: { shipmentId: Number(matchingShipment.idShipment) },

      });

    }

  }

}



export async function syncShipmentStoreIdsForOrder(

  tx: any,

  orderId: number,

  userId: bigint | number,

  sales: SaleWithShipment[],

): Promise<Map<number, number | null>> {

  const storeIdByProduct = new Map<number, number | null>();



  const slcCart = await tx.carts.findFirst({

    where: { userId: BigInt(userId) },

  });



  const cartItems = slcCart

    ? await (tx?.cart_items || tx.cartItems).findMany({

        where: {

          carId: slcCart.idCart,

          productId: { in: sales.map((s) => Number(s.productId)) },

        },

      })

    : [];



  const shipments = await tx.shipments.findMany({

    where: { orderId },

    orderBy: { idShipment: "asc" },

  });



  const salesOrdered = [...sales].sort(

    (a, b) => Number(a.idSale) - Number(b.idSale),

  );



  for (const sale of salesOrdered) {

    if (!sale) continue;



    const productId = Number(sale.productId);



    const linkedShipment =

      sale.shipments ??

      (sale.shipmentId

        ? shipments.find(

            (sh: { idShipment: bigint }) =>

              Number(sh.idShipment) === Number(sale.shipmentId),

          )

        : null);



    const existingStoreId = normalizeStoreId(linkedShipment?.storeId);



    const matchingCartItem = cartItems.find((ci: { productId: bigint; storeId: number | null }) => {

      if (Number(ci.productId) !== productId) return false;

      if (existingStoreId != null && ci.storeId != null) {

        return Number(ci.storeId) === existingStoreId;

      }

      return true;

    });



    const cartStoreId = normalizeStoreId(matchingCartItem?.storeId);

    const resolvedStoreId = existingStoreId ?? cartStoreId;

    storeIdByProduct.set(productId, resolvedStoreId);



    const shipmentId = linkedShipment?.idShipment

      ? Number(linkedShipment.idShipment)

      : null;



    if (shipmentId == null || resolvedStoreId == null) continue;



    await tx.shipments.update({

      where: { idShipment: shipmentId },

      data: { storeId: resolvedStoreId },

    });

  }



  return storeIdByProduct;

}



export async function decrementProductStockForSales(
  tx: any,
  sales: SaleWithShipment[],
  meta?: { orderId?: number; userId?: number | null },
): Promise<Array<{ idProduct: number; stock: number }>> {
  const updates: Array<{ idProduct: number; stock: number }> = [];
  const orderId = meta?.orderId ?? null;
  const userId = meta?.userId ?? null;

  for (const sale of sales) {
    const productId = Number(sale.productId);
    const quantity = Number(sale.quantity) || 0;
    if (quantity <= 0) continue;

    const updated = await tx.products.updateMany({
      where: {
        idProduct: productId,
        stock: { gte: quantity },
      },
      data: { stock: { decrement: quantity } },
    });

    if (updated.count === 0) {
      throw new Error(
        `Stock global insuficiente para producto ${productId} (cantidad ${quantity})`,
      );
    }

    updates.push({ idProduct: productId, stock: quantity });

    // Ledger unificado (misma tabla que POS). Sin Prisma model en pasarela → SQL.
    try {
      await tx.$executeRawUnsafe(
        `INSERT INTO inventory_movements
          (productId, branchId, userId, delta, reason, refType, refId, note, createdAt)
         VALUES (?, NULL, ?, ?, 'web_sale', 'order', ?, ?, NOW())`,
        productId,
        userId,
        -quantity,
        orderId != null ? String(orderId) : null,
        orderId != null ? `Venta web orden ${orderId}` : "Venta web",
      );
    } catch (err) {
      console.warn(
        "[stock] No se pudo registrar inventory_movements (¿migración Fase 1 aplicada?):",
        err instanceof Error ? err.message : err,
      );
    }
  }

  return updates;
}

export async function decrementBranchStockForSales(
  tx: any,
  sales: SaleWithShipment[],
  storeIdByProduct?: Map<number, number | null>,
  meta?: { orderId?: number; userId?: number | null },
) {
  const orderId = meta?.orderId ?? null;
  const userId = meta?.userId ?? null;

  for (const sale of sales) {
    const productId = Number(sale.productId);
    const quantity = Number(sale.quantity) || 0;
    if (quantity <= 0) continue;

    const storeId =
      normalizeStoreId(sale.shipments?.storeId) ??
      storeIdByProduct?.get(productId) ??
      null;

    if (storeId == null) continue;

    const branchStock = await tx.product_stock.findFirst({
      where: {
        productId,
        branchId: Number(storeId),
      },
    });

    if (!branchStock) continue;

    const updated = await tx.product_stock.updateMany({
      where: {
        productId,
        branchId: Number(storeId),
        stock: { gte: quantity },
      },
      data: { stock: { decrement: quantity } },
    });

    if (updated.count === 0) {
      console.warn(
        `[webhook] Stock insuficiente en sucursal ${storeId} para producto ${productId}; se continúa.`,
      );
      continue;
    }

    try {
      await tx.$executeRawUnsafe(
        `INSERT INTO inventory_movements
          (productId, branchId, userId, delta, reason, refType, refId, note, createdAt)
         VALUES (?, ?, ?, ?, 'web_sale_branch', 'order', ?, ?, NOW())`,
        productId,
        Number(storeId),
        userId,
        -quantity,
        orderId != null ? String(orderId) : null,
        orderId != null
          ? `Venta web orden ${orderId} sucursal ${storeId}`
          : `Venta web sucursal ${storeId}`,
      );
    } catch (err) {
      console.warn(
        "[stock] No se pudo registrar inventory_movements branch:",
        err instanceof Error ? err.message : err,
      );
    }
  }
}



export async function clearCartItemsForOrder(

  tx: any,

  userId: bigint | number,

  sales?: SaleWithShipment[],

) {

  const slcCart = await tx.carts.findFirst({

    where: { userId: BigInt(userId) },

  });

  if (!slcCart) return;



  const productIds = sales?.length

    ? [...new Set(sales.map((sale) => Number(sale.productId)))]

    : [];



  if (productIds.length === 0) return;



  await ((tx as any).cart_items || (tx as any).cartItems).updateMany({

    where: {

      carId: slcCart.idCart,

      active: 1,

      productId: { in: productIds },

    },

    data: { active: 0, quantity: 0 },

  });

}

