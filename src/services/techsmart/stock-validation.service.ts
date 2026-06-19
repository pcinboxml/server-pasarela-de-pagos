import { TECHSMART_PROVIDER_ID } from "../../constants/techsmart.constants";
import { getExistenciaProducto, TechSmartWsError } from "../../config/techsmart.client";
import { prisma } from "../../db/prismaClient";
import { TechSmartValidationError } from "./techsmart.service";

export type TechSmartCheckoutItem = {
  idProduct: number;
  idProductExt?: string | null;
  quantity: number;
  providerId?: number | null;
};

export async function validateTechSmartStockForCheckoutItems(
  items: TechSmartCheckoutItem[],
): Promise<void> {
  const techSmartItems = items.filter(
    (item) => Number(item.providerId) === TECHSMART_PROVIDER_ID,
  );

  if (techSmartItems.length === 0) {
    return;
  }

  const errors: string[] = [];

  for (const item of techSmartItems) {
    let idProductExt = item.idProductExt ? String(item.idProductExt) : null;

    if (!idProductExt) {
      const product = await prisma.products.findFirst({
        where: {
          idProduct: Number(item.idProduct),
          providerId: TECHSMART_PROVIDER_ID,
          active: 1,
        },
        select: {
          idProductExt: true,
          name: true,
        },
      });

      if (!product?.idProductExt) {
        errors.push(`Producto ${item.idProduct} sin idProductExt configurado`);
        continue;
      }

      idProductExt = String(product.idProductExt);
    }

    try {
      const existencia = await getExistenciaProducto(idProductExt);
      const stock = Number(existencia.Existencia);
      const quantity = Number(item.quantity);

      if (!Number.isFinite(stock) || stock < quantity) {
        errors.push(
          `${existencia.Descripcion || idProductExt}: existencia ${stock}, solicitado ${quantity}`,
        );
      }
    } catch (error) {
      const message =
        error instanceof TechSmartWsError
          ? error.message
          : error instanceof Error
            ? error.message
            : "Error al consultar existencia";

      errors.push(`${idProductExt}: ${message}`);
    }
  }

  if (errors.length > 0) {
    throw new TechSmartValidationError(
      `Stock TechSmart insuficiente o no disponible: ${errors.join("; ")}`,
    );
  }
}

export async function validateTechSmartStockForOrderSales(
  sales: Array<{
    quantity: number | null;
    products: {
      idProduct: bigint | number;
      idProductExt: string | null;
      providerId: bigint | number;
    };
  }>,
): Promise<void> {
  const techSmartSales = sales.filter(
    (sale) => Number(sale.products.providerId) === TECHSMART_PROVIDER_ID,
  );

  if (techSmartSales.length === 0) {
    return;
  }

  await validateTechSmartStockForCheckoutItems(
    techSmartSales.map((sale) => ({
      idProduct: Number(sale.products.idProduct),
      idProductExt: sale.products.idProductExt,
      quantity: Number(sale.quantity || 1),
      providerId: TECHSMART_PROVIDER_ID,
    })),
  );
}
