import { DICOTECH_PROVIDER_ID } from "../../constants/dicotech.constants";
import { prisma } from "../../db/prismaClient";
import { resolveDicotechZegucomStoreId } from "../branches.service";
import {
  formatDicotechHttpError,
  postDicotechGetProductBatched,
} from "./dicotech-api.service";

export class DicotechValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DicotechValidationError";
  }
}

export type DicotechCheckoutItem = {
  idProduct: number;
  idProductExt?: string | null;
  quantity: number;
  providerId?: number | null;
  storeId?: number | string | bigint | null;
};

type ZegucomProductStores = Record<string, string | number>;

function parseAvailableAtStore(
  stores: ZegucomProductStores | undefined,
  zegucomStoreId: number,
): number {
  if (!stores || typeof stores !== "object") {
    return 0;
  }

  const raw =
    stores[String(zegucomStoreId)] ??
    stores[zegucomStoreId as unknown as string];
  const parsed = Number(raw);
  return Number.isFinite(parsed) ? parsed : 0;
}

async function fetchZegucomProducts(
  items: Array<{ code: string; store: number }>,
): Promise<Map<string, number>> {
  const availability = new Map<string, number>();
  const rows = await postDicotechGetProductBatched(items);

  for (const { code, store, row } of rows) {
    const key = `${code}@${store}`;
    const entry = row as {
      result?: boolean;
      data?: {
        stores?: ZegucomProductStores;
        store?: ZegucomProductStores;
        Stores?: ZegucomProductStores;
      };
    };

    if (!entry?.result || !entry?.data) {
      availability.set(key, 0);
      continue;
    }

    const stores =
      entry.data.stores ?? entry.data.store ?? entry.data.Stores;

    availability.set(key, parseAvailableAtStore(stores, store));
  }

  return availability;
}

export async function validateDicotechStockForCheckoutItems(
  items: DicotechCheckoutItem[],
): Promise<void> {
  const dicotechItems = items.filter(
    (item) => Number(item.providerId) === DICOTECH_PROVIDER_ID,
  );

  if (dicotechItems.length === 0) {
    return;
  }

  const errors: string[] = [];
  const requestItems: Array<{
    code: string;
    store: number;
    quantity: number;
    label: string;
  }> = [];

  for (const item of dicotechItems) {
    let code = item.idProductExt ? String(item.idProductExt).trim() : "";

    if (!code) {
      const product = await prisma.products.findFirst({
        where: {
          idProduct: Number(item.idProduct),
          providerId: DICOTECH_PROVIDER_ID,
          active: 1,
        },
        select: { idProductExt: true, name: true },
      });

      if (!product?.idProductExt) {
        errors.push(`Producto ${item.idProduct} sin clave Dicotech (idProductExt)`);
        continue;
      }

      code = String(product.idProductExt);
    }

    const zegucomStore = await resolveDicotechZegucomStoreId(item.storeId);
    if (zegucomStore == null) {
      errors.push(
        `${code}: no se pudo resolver almacén Zegucom para storeId ${item.storeId ?? "null"}`,
      );
      continue;
    }

    requestItems.push({
      code,
      store: zegucomStore,
      quantity: Number(item.quantity) || 1,
      label: code,
    });
  }

  if (errors.length > 0) {
    throw new DicotechValidationError(
      `Stock Dicotech insuficiente o no disponible: ${errors.join("; ")}`,
    );
  }

  try {
    const availability = await fetchZegucomProducts(
      requestItems.map((item) => ({ code: item.code, store: item.store })),
    );

    for (const item of requestItems) {
      const key = `${item.code}@${item.store}`;
      const available = availability.get(key) ?? 0;

      if (available < item.quantity) {
        errors.push(
          `${item.label} (almacén ${item.store}): existencia ${available}, solicitado ${item.quantity}`,
        );
      }
    }
  } catch (error) {
    if (error instanceof DicotechValidationError) {
      throw error;
    }

    throw new DicotechValidationError(formatDicotechHttpError(error));
  }

  if (errors.length > 0) {
    throw new DicotechValidationError(
      `Stock Dicotech insuficiente o no disponible: ${errors.join("; ")}`,
    );
  }
}

export async function validateDicotechStockForOrderSales(
  sales: Array<{
    quantity: number | null;
    shipments?: { storeId?: bigint | number | null } | null;
    products: {
      idProduct: bigint | number;
      idProductExt: string | null;
      providerId: bigint | number;
    };
  }>,
): Promise<void> {
  const dicotechSales = sales.filter(
    (sale) => Number(sale.products.providerId) === DICOTECH_PROVIDER_ID,
  );

  if (dicotechSales.length === 0) {
    return;
  }

  await validateDicotechStockForCheckoutItems(
    dicotechSales.map((sale) => ({
      idProduct: Number(sale.products.idProduct),
      idProductExt: sale.products.idProductExt,
      quantity: Number(sale.quantity || 1),
      providerId: DICOTECH_PROVIDER_ID,
      storeId: sale.shipments?.storeId ?? null,
    })),
  );
}
