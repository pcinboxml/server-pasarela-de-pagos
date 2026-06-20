import { DICOTECH_PROVIDER_ID } from "../constants/dicotech.constants";
import {
  isTechSmartBranchDisabled,
  TECHSMART_PROVIDER_ID,
} from "../constants/techsmart.constants";
import { prisma } from "../db/prismaClient";
import { getCheckoutProviderIdsFromProducts } from "./paymentValidation";
import {
  validateDicotechStockForCheckoutItems,
  DicotechValidationError,
} from "./dicotech/stock-validation.service";
import {
  validateTechSmartStockForCheckoutItems,
} from "./techsmart/stock-validation.service";
import { TechSmartValidationError } from "./techsmart/techsmart.service";

export type CheckoutStockItem = {
  idProduct: number;
  idProductExt?: string | null;
  quantity: number;
  providerId?: number | null;
  storeId?: number | string | bigint | null;
};

export type CheckoutStockValidationContext = {
  authHeader?: string;
};

export class CheckoutStockValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CheckoutStockValidationError";
  }
}

/** 1 = PCInBOX (stock BD), 2 = TechSmart (WS), 3 = Dicotech (API Zegucom) */
const PCINBOX_PROVIDER_ID = 1;

function filterItemsByProvider(
  items: CheckoutStockItem[],
  providerId: number,
): CheckoutStockItem[] {
  return items.filter((item) => Number(item.providerId) === providerId);
}

/** providerId e idProductExt desde BD — no confiar en el payload del cliente. */
async function resolveCheckoutStockItemsFromDb(
  items: CheckoutStockItem[],
): Promise<CheckoutStockItem[]> {
  if (items.length === 0) {
    return items;
  }

  const productIds = [
    ...new Set(
      items
        .map((item) => Number(item.idProduct))
        .filter((id) => Number.isFinite(id)),
    ),
  ];

  const dbProducts = await prisma.products.findMany({
    where: { idProduct: { in: productIds }, active: 1 },
    select: { idProduct: true, providerId: true, idProductExt: true },
  });

  const productMap = new Map(
    dbProducts.map((product) => [Number(product.idProduct), product]),
  );

  return items.map((item) => {
    const dbProduct = productMap.get(Number(item.idProduct));
    const idProductExt =
      item.idProductExt?.toString().trim() ||
      dbProduct?.idProductExt?.toString() ||
      null;

    return {
      ...item,
      providerId: dbProduct ? Number(dbProduct.providerId) : null,
      idProductExt,
    };
  });
}

async function validatePcinboxStockForCheckoutItems(
  items: CheckoutStockItem[],
): Promise<void> {
  if (items.length === 0) {
    return;
  }

  const errors: string[] = [];

  for (const item of items) {
    const quantity = Number(item.quantity) || 1;
    const product = await prisma.products.findFirst({
      where: {
        idProduct: Number(item.idProduct),
        active: 1,
      },
      select: { stock: true, name: true },
    });

    if (!product) {
      errors.push(`Producto ${item.idProduct} no encontrado`);
      continue;
    }

    let available = Number(product.stock ?? 0);

    if (item.storeId != null && item.storeId !== "") {
      const branchStock = await prisma.product_stock.findFirst({
        where: {
          productId: Number(item.idProduct),
          branchId: Number(item.storeId),
        },
        select: { stock: true },
      });

      if (branchStock?.stock != null) {
        available = Number(branchStock.stock);
      }
    }

    if (!Number.isFinite(available) || available < quantity) {
      errors.push(
        `${product.name || item.idProduct}: existencia ${available}, solicitado ${quantity}`,
      );
    }
  }

  if (errors.length > 0) {
    throw new CheckoutStockValidationError(
      `Stock PCInBOX insuficiente: ${errors.join("; ")}`,
    );
  }
}

async function validateTechSmartBranchesForCheckoutItems(
  items: CheckoutStockItem[],
): Promise<void> {
  const techSmartItems = filterItemsByProvider(items, TECHSMART_PROVIDER_ID);
  if (techSmartItems.length === 0) {
    return;
  }

  const storeIds = [
    ...new Set(
      techSmartItems
        .map((item) =>
          item.storeId != null && item.storeId !== ""
            ? Number(item.storeId)
            : null,
        )
        .filter((id): id is number => id != null && Number.isFinite(id)),
    ),
  ];

  if (storeIds.length === 0) {
    return;
  }

  const branches = await prisma.branches.findMany({
    where: { idBranche: { in: storeIds } },
    select: { idBranche: true, name: true },
  });

  const branchNameById = new Map(
    branches.map((branch) => [Number(branch.idBranche), branch.name]),
  );

  for (const item of techSmartItems) {
    if (item.storeId == null || item.storeId === "") {
      continue;
    }

    const branchName = branchNameById.get(Number(item.storeId));
    if (isTechSmartBranchDisabled(branchName)) {
      throw new CheckoutStockValidationError(
        "La sucursal CDMX no está disponible para compras de productos TechSmart.",
      );
    }
  }
}

async function validateStockByActiveProviders(
  resolvedItems: CheckoutStockItem[],
  activeProviderIds: Set<number>,
  context?: CheckoutStockValidationContext,
): Promise<void> {
  if (activeProviderIds.has(PCINBOX_PROVIDER_ID)) {
    await validatePcinboxStockForCheckoutItems(
      filterItemsByProvider(resolvedItems, PCINBOX_PROVIDER_ID),
    );
  }

  if (activeProviderIds.has(TECHSMART_PROVIDER_ID)) {
    const techSmartItems = filterItemsByProvider(
      resolvedItems,
      TECHSMART_PROVIDER_ID,
    );
    await validateTechSmartBranchesForCheckoutItems(techSmartItems);
    await validateTechSmartStockForCheckoutItems(techSmartItems, context);
  }

  if (activeProviderIds.has(DICOTECH_PROVIDER_ID)) {
    await validateDicotechStockForCheckoutItems(
      filterItemsByProvider(resolvedItems, DICOTECH_PROVIDER_ID),
    );
  }
}

export async function validateCheckoutStockForItems(
  items: CheckoutStockItem[],
  context?: CheckoutStockValidationContext,
): Promise<void> {
  const dataProduct = items.map((item) => ({
    idProduct: item.idProduct,
    quantity: item.quantity,
    storeId: item.storeId,
  }));

  const activeProviderIds =
    await getCheckoutProviderIdsFromProducts(dataProduct);
  const resolvedItems = await resolveCheckoutStockItemsFromDb(items);

  try {
    await validateStockByActiveProviders(
      resolvedItems,
      activeProviderIds,
      context,
    );
  } catch (error) {
    if (
      error instanceof TechSmartValidationError ||
      error instanceof DicotechValidationError ||
      error instanceof CheckoutStockValidationError
    ) {
      throw new CheckoutStockValidationError(
        error instanceof Error ? error.message : "Error de stock",
      );
    }

    throw error;
  }
}

export async function validateCheckoutStockForOrderSales(
  sales: Array<{
    quantity: number | null;
    shipments?: { storeId?: bigint | number | null } | null;
    products: {
      idProduct: bigint | number;
      idProductExt: string | null;
      providerId: bigint | number;
    };
  }>,
  context?: CheckoutStockValidationContext,
): Promise<void> {
  const items: CheckoutStockItem[] = sales.map((sale) => ({
    idProduct: Number(sale.products.idProduct),
    idProductExt: sale.products.idProductExt,
    quantity: Number(sale.quantity || 1),
    providerId: Number(sale.products.providerId),
    storeId: sale.shipments?.storeId ?? null,
  }));

  const dataProduct = items.map((item) => ({
    idProduct: item.idProduct,
    quantity: item.quantity,
    storeId: item.storeId,
  }));

  const activeProviderIds =
    await getCheckoutProviderIdsFromProducts(dataProduct);
  const resolvedItems = await resolveCheckoutStockItemsFromDb(items);

  try {
    await validateStockByActiveProviders(
      resolvedItems,
      activeProviderIds,
      context,
    );
  } catch (error) {
    if (
      error instanceof TechSmartValidationError ||
      error instanceof DicotechValidationError ||
      error instanceof CheckoutStockValidationError
    ) {
      throw new CheckoutStockValidationError(
        error instanceof Error ? error.message : "Error de stock",
      );
    }

    throw error;
  }
}

export type OrderSaleWithProduct = {
  quantity: number | null;
  shipments?: { storeId?: bigint | number | null } | null;
  products: {
    idProduct: bigint | number;
    idProductExt: string | null;
    providerId: bigint | number;
  };
};

/**
 * Valida stock live (PCInBOX + TechSmart + Dicotech) antes de decrementar inventario
 * o llamar APIs de proveedor en webhooks post-pago.
 * Si falla, retorna false (pago ya capturado → revisión manual).
 */
export async function validateOrderStockBeforeWebhookFulfillment(
  idOrder: number,
  sales: OrderSaleWithProduct[],
): Promise<boolean> {
  try {
    await validateCheckoutStockForOrderSales(sales);
    return true;
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Error de validación de stock";

    console.error(
      `[stock] Orden ${idOrder}: stock insuficiente antes de fulfillment — ${message}`,
    );

    return false;
  }
}

export {
  DICOTECH_PROVIDER_ID,
  TECHSMART_PROVIDER_ID,
};
