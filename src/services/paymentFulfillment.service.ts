import { normalizeStoreId } from "./utils";

export type SaleWithShipment = {
  idSale: bigint | number;
  productId: bigint | number;
  quantity: number | null;
  status?: string | null;
  shipmentId?: bigint | number | null;
  shipments?: {
    idShipment?: bigint | number;
    storeId?: number | null;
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
    where: { orderId },
    orderBy: { idSale: "asc" },
  });

  const shipments = await tx.shipments.findMany({
    where: { orderId },
    orderBy: { idShipment: "asc" },
  });

  if (sales.length === 0 || shipments.length === 0) return;

  // Un shipment por bloque: si solo hay uno, todas las sales apuntan a él.
  if (shipments.length === 1) {
    const shipmentId = Number(shipments[0].idShipment);
    for (const sale of sales) {
      if (sale.shipmentId) continue;
      await tx.sales.update({
        where: { idSale: Number(sale.idSale) },
        data: { shipmentId },
      });
    }
    return;
  }

  for (let index = 0; index < sales.length; index++) {
    const sale = sales[index];
    const shipment = shipments[index];
    if (!sale || !shipment || sale.shipmentId) continue;

    await tx.sales.update({
      where: { idSale: Number(sale.idSale) },
      data: { shipmentId: Number(shipment.idShipment) },
    });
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

  for (let index = 0; index < salesOrdered.length; index++) {
    const sale = salesOrdered[index];
    if (!sale) continue;

    const productId = Number(sale.productId);

    const linkedShipment =
      sale.shipments ??
      (sale.shipmentId
        ? shipments.find(
            (sh: { idShipment: bigint }) =>
              Number(sh.idShipment) === Number(sale.shipmentId),
          )
        : shipments[index]);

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
): Promise<Array<{ idProduct: number; stock: number }>> {
  const updates: Array<{ idProduct: number; stock: number }> = [];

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
  }

  return updates;
}

export async function decrementBranchStockForSales(
  tx: any,
  sales: SaleWithShipment[],
  storeIdByProduct?: Map<number, number | null>,
) {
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
