import { TECHSMART_PROVIDER_ID } from "../../constants/techsmart.constants";
import { prisma } from "../../db/prismaClient";
import { TechSmartWsError } from "../../config/techsmart.client";

export function shouldUseTechSmartDbStockFallback(error: unknown): boolean {
  if (process.env.TECHSMART_STOCK_FALLBACK_DB === "false") {
    return false;
  }

  if (process.env.TECHSMART_STOCK_FALLBACK_DB === "true") {
    return true;
  }

  if (process.env.NODE_ENV !== "local") {
    return false;
  }

  return (
    error instanceof TechSmartWsError &&
    ["WS_BUSINESS_ERROR", "CONNECTION_ERROR", "HTTP_ERROR", "INVALID_RESPONSE", "CONFIG_ERROR"].includes(
      error.code,
    )
  );
}

export async function resolveTechSmartDbStock(
  idProduct: number,
  storeId?: number | string | bigint | null,
): Promise<number | null> {
  const product = await prisma.products.findFirst({
    where: {
      idProduct: Number(idProduct),
      providerId: TECHSMART_PROVIDER_ID,
      active: 1,
    },
    select: { stock: true },
  });

  if (!product) {
    return null;
  }

  let available = Number(product.stock ?? 0);

  if (storeId != null && storeId !== "") {
    const branchStock = await prisma.product_stock.findFirst({
      where: {
        productId: Number(idProduct),
        branchId: Number(storeId),
      },
      select: { stock: true },
    });

    if (branchStock?.stock != null) {
      available = Number(branchStock.stock);
    }
  }

  return Number.isFinite(available) ? available : null;
}
