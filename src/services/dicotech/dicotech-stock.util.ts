import { DICOTECH_PROVIDER_ID } from "../../constants/dicotech.constants";
import { prisma } from "../../db/prismaClient";
import { DicotechApiError } from "./dicotech-api.service";
import { logDicotechService } from "../../utils/dicotech-logger.util";
import axios from "axios";

export function shouldUseDicotechDbStockFallback(error: unknown): boolean {
  if (process.env.DICOTECH_STOCK_FALLBACK_DB === "false") {
    return false;
  }

  if (error instanceof DicotechApiError) {
    return true;
  }

  if (axios.isAxiosError(error)) {
    return true;
  }

  return process.env.DICOTECH_STOCK_FALLBACK_DB === "true";
}

export async function resolveDicotechDbStock(
  idProductExt: string,
  storeId?: number | string | bigint | null,
): Promise<number | null> {
  logDicotechService("resolveDicotechDbStock", "in", {
    idProductExt,
    storeId,
  });

  const product = await prisma.products.findFirst({
    where: {
      idProductExt: String(idProductExt),
      providerId: DICOTECH_PROVIDER_ID,
      active: 1,
    },
    select: { idProduct: true, stock: true },
  });

  if (!product) {
    logDicotechService("resolveDicotechDbStock", "out", {
      idProductExt,
      storeId,
      stock: null,
    });
    return null;
  }

  let available = Number(product.stock ?? 0);

  if (storeId != null && storeId !== "") {
    const branchStock = await prisma.product_stock.findFirst({
      where: {
        productId: Number(product.idProduct),
        branchId: Number(storeId),
      },
      select: { stock: true },
    });

    if (branchStock?.stock != null) {
      available = Number(branchStock.stock);
    }
  }

  const result = Number.isFinite(available) ? available : null;
  logDicotechService("resolveDicotechDbStock", "out", {
    idProductExt,
    storeId,
    stock: result,
  });
  return result;
}
