import { TECHSMART_PROVIDER_ID } from "../../constants/techsmart.constants";
import { TechSmartValidationError } from "./techsmart.service";
import { resolveTechSmartDbStock } from "./techsmart-stock.util";
import { logTechSmartService } from "../../utils/techsmart-logger.util";

export type TechSmartCheckoutItem = {
  idProduct: number;
  idProductExt?: string | null;
  quantity: number;
  providerId?: number | null;
  storeId?: number | string | bigint | null;
};

export type TechSmartStockValidationContext = {
  authHeader?: string;
};

export async function validateTechSmartStockForCheckoutItems(
  items: TechSmartCheckoutItem[],
  _context?: TechSmartStockValidationContext,
): Promise<void> {
  logTechSmartService("validateTechSmartStockForCheckoutItems", "in", {
    itemCount: items.length,
    items,
  });

  const techSmartItems = items.filter(
    (item) => Number(item.providerId) === TECHSMART_PROVIDER_ID,
  );

  if (techSmartItems.length === 0) {
    return;
  }

  const errors: string[] = [];

  for (const item of techSmartItems) {
    const quantity = Number(item.quantity) || 1;
    const label = item.idProductExt || item.idProduct;
    const dbStock = await resolveTechSmartDbStock(
      Number(item.idProduct),
      item.storeId,
    );

    if (dbStock == null) {
      errors.push(`Producto ${item.idProduct} no encontrado`);
      continue;
    }

    if (dbStock < quantity) {
      errors.push(
        `${label}: existencia local ${dbStock}, solicitado ${quantity}`,
      );
    }
  }

  if (errors.length > 0) {
    const message = `Stock TechSmart insuficiente o no disponible: ${errors.join("; ")}`;
    logTechSmartService("validateTechSmartStockForCheckoutItems", "error", {
      message,
      errors,
    });
    throw new TechSmartValidationError(message);
  }

  logTechSmartService("validateTechSmartStockForCheckoutItems", "out", {
    ok: true,
    validated: techSmartItems.length,
  });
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
  context?: TechSmartStockValidationContext,
): Promise<void> {
  logTechSmartService("validateTechSmartStockForOrderSales", "in", {
    salesCount: sales.length,
  });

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
    context,
  );

  logTechSmartService("validateTechSmartStockForOrderSales", "out", { ok: true });
}
