import { TECHSMART_PROVIDER_ID } from "../../constants/techsmart.constants";
import { TechSmartWsError } from "../../config/techsmart.client";
import { prisma } from "../../db/prismaClient";
import { TechSmartValidationError } from "./techsmart.service";
import { fetchTechSmartExistencia } from "./techsmart-existencia.service";
import {
  resolveTechSmartDbStock,
  shouldUseTechSmartDbStockFallback,
} from "./techsmart-stock.util";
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
  context?: TechSmartStockValidationContext,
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
      const existencia = await fetchTechSmartExistencia(idProductExt, {
        idProduct: Number(item.idProduct),
        storeId: item.storeId ?? null,
        ...(context?.authHeader ? { authHeader: context.authHeader } : {}),
      });
      const stock = Number(existencia.Existencia);
      const quantity = Number(item.quantity);

      if (!Number.isFinite(stock) || stock < quantity) {
        errors.push(
          `${existencia.Descripcion || idProductExt}: existencia ${stock}, solicitado ${quantity}`,
        );
      }
    } catch (error) {
      const dbStock = await resolveTechSmartDbStock(
        Number(item.idProduct),
        item.storeId,
      );

      if (dbStock != null) {
        const quantity = Number(item.quantity);
        if (dbStock < quantity) {
          errors.push(
            `${idProductExt}: existencia local ${dbStock}, solicitado ${quantity}`,
          );
        } else if (shouldUseTechSmartDbStockFallback(error)) {
          console.warn(
            `[techsmart] WS no disponible; stock validado con BD (${dbStock}) para ${idProductExt}.`,
          );
        }
        continue;
      }

      if (shouldUseTechSmartDbStockFallback(error)) {
        console.warn(
          `[techsmart] WS no disponible y sin stock en BD para ${idProductExt}; se permite continuar checkout.`,
        );
        continue;
      }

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
