import {
  TECHSMART_PROVIDER_ID,
  TECHSMART_WEB_SERVICE_BRANCH_NAMES,
  usesTechSmartWebService,
} from "../../constants/techsmart.constants";
import { logTechSmartService } from "../../utils/techsmart-logger.util";
import { prisma } from "../../db/prismaClient";
import { TechSmartWsError } from "../../config/techsmart.client";

export function shouldUseTechSmartDbStockFallback(error: unknown): boolean {
  if (process.env.TECHSMART_STOCK_FALLBACK_DB === "false") {
    return false;
  }

  if (error instanceof TechSmartWsError) {
    return true;
  }

  return process.env.TECHSMART_STOCK_FALLBACK_DB === "true";
}

export async function resolveTechSmartDbStock(
  idProduct: number,
  storeId?: number | string | bigint | null,
): Promise<number | null> {
  logTechSmartService("resolveTechSmartDbStock", "in", { idProduct, storeId });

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

  const result = Number.isFinite(available) ? available : null;
  logTechSmartService("resolveTechSmartDbStock", "out", {
    idProduct,
    storeId,
    stock: result,
  });
  return result;
}

export async function partitionTechSmartItemsByWebService<
  T extends { storeId?: number | string | bigint | null },
>(items: T[]): Promise<{ wsItems: T[]; localItems: T[] }> {
  if (TECHSMART_WEB_SERVICE_BRANCH_NAMES.length === 0) {
    return { wsItems: [], localItems: items };
  }
  const storeIds = [
    ...new Set(
      items
        .map((item) =>
          item.storeId != null && item.storeId !== ""
            ? Number(item.storeId)
            : null,
        )
        .filter((id): id is number => id != null && Number.isFinite(id)),
    ),
  ];

  const branches =
    storeIds.length > 0
      ? await prisma.branches.findMany({
          where: { idBranche: { in: storeIds } },
          select: { idBranche: true, name: true },
        })
      : [];

  const localStoreIds = new Set(
    branches
      .filter((branch) => !usesTechSmartWebService(branch.name))
      .map((branch) => Number(branch.idBranche)),
  );

  const wsItems: T[] = [];
  const localItems: T[] = [];

  for (const item of items) {
    const storeId =
      item.storeId != null && item.storeId !== ""
        ? Number(item.storeId)
        : null;
    if (storeId != null && localStoreIds.has(storeId)) {
      localItems.push(item);
    } else {
      wsItems.push(item);
    }
  }

  return { wsItems, localItems };
}
