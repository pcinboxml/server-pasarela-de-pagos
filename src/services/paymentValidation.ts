import { prisma } from "../db/prismaClient";

export async function calculateOrderTotal(
  userId: number,
  dataProduct: any[],
  dataPurchase: any
): Promise<{
  productSubtotal: number;
  shippingTotal: number;
  insuranceTotal: number;
  grandTotal: number;
}> {
  if (!Array.isArray(dataProduct) || dataProduct.length === 0) {
    throw new Error("La lista de productos no puede estar vacía.");
  }

  // 1. Obtener los productos desde la base de datos para usar los precios reales
  const productIds = dataProduct.map((p) => Number(p.idProduct));
  const dbProducts = await prisma.products.findMany({
    where: {
      idProduct: { in: productIds },
      active: 1,
    },
  });

  const productMap = new Map<number, any>();
  for (const p of dbProducts) {
    productMap.set(Number(p.idProduct), p);
  }

  // 2. Agrupar productos por storeId y providerId (mismo agrupamiento que en el cliente)
  const groups: Record<
    string,
    { storeId: string; providerId: number; products: any[]; subtotal: number }
  > = {};

  for (const item of dataProduct) {
    const dbProduct = productMap.get(Number(item.idProduct));
    if (!dbProduct) {
      throw new Error(`Producto ${item.idProduct} no encontrado o inactivo`);
    }

    const storeId = item.storeId || "null";
    const providerId = Number(dbProduct.providerId);
    const groupKey = `${storeId}-${providerId}`;

    if (!groups[groupKey]) {
      groups[groupKey] = {
        storeId,
        providerId,
        products: [],
        subtotal: 0,
      };
    }

    const price = Number(dbProduct.price);
    const qty = Number(item.quantity);
    groups[groupKey].products.push({
      ...dbProduct,
      quantity: qty,
    });
    groups[groupKey].subtotal += price * qty;
  }

  // 3. Calcular totales
  let productSubtotal = 0;
  let shippingTotal = 0;
  let insuranceTotal = 0;

  for (const [groupKey, group] of Object.entries(groups)) {
    productSubtotal += group.subtotal;

    const purchaseOption = dataPurchase[groupKey];
    if (!purchaseOption) continue;

    const { shipping_method, idAddress, costoSeguroEnvio } = purchaseOption;

    if (shipping_method === "sucursal") {
      continue;
    }

    // Envío León (personalizado)
    if (shipping_method === "envioLeon") {
      if (idAddress) {
        const addr = await prisma.addresses.findFirst({
          where: { idAddress: Number(idAddress), active: 1 },
        });
        if (addr) {
          const zone = await prisma.shippingbyzone.findFirst({
            where: { name: addr.city || "", active: 1 },
          });
          if (zone) {
            shippingTotal += Number(zone.price);
          }
        }
      }
    }

    // Paquete Express
    if (shipping_method === "paqueteexpress") {
      let totalVolWeight = 0;
      for (const p of group.products) {
        const volWeight =
          (Number(p.largo || 0) * Number(p.width || 0) * Number(p.height || 0)) /
          5000;
        totalVolWeight += Number(volWeight.toFixed(2)) * p.quantity;
      }

      const tarifasPaqueteExpress = [
        { max: 5, price: 303 },
        { max: 10, price: 329 },
        { max: 15, price: 396 },
      ];

      const tarifa = tarifasPaqueteExpress.find((t) => totalVolWeight <= t.max);
      if (tarifa) {
        shippingTotal += tarifa.price;
      } else if (totalVolWeight > 15) {
        shippingTotal += 396; // Límite máximo
      }
    }

    // Estafeta
    if (shipping_method === "estafeta") {
      shippingTotal += 178.0;
    }

    // Seguro de envío (Solo para proveedor 3)
    if (group.providerId === 3 && costoSeguroEnvio && Number(costoSeguroEnvio) > 0) {
      const seguro = Math.ceil(group.subtotal / 1000) * 17.4;
      insuranceTotal += seguro;
    }
  }

  const grandTotal = productSubtotal + shippingTotal + insuranceTotal;
  return {
    productSubtotal: Math.round((productSubtotal + Number.EPSILON) * 100) / 100,
    shippingTotal: Math.round((shippingTotal + Number.EPSILON) * 100) / 100,
    insuranceTotal: Math.round((insuranceTotal + Number.EPSILON) * 100) / 100,
    grandTotal: Math.round((grandTotal + Number.EPSILON) * 100) / 100,
  };
}
