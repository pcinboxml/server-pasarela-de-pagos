import { prisma } from "../../db/prismaClient";
import {
  DICOTECH_PROVIDER_ID,
  DICOTECH_CREATE_PURCHASE_MAX_ITEMS,
} from "../../constants/dicotech.constants";
import {
  DICOTECH_EXTERNAL_STORE_BY_NAME,
  resolveDicotechZegucomStoreId,
} from "../branches.service";
import { generateUniqueTrackingNumber } from "../utils";
import { logDicotechService } from "../../utils/dicotech-logger.util";
import { postDicotechService } from "./dicotech-api.service";
import { generateShippingGuidePdfBase64 } from "../techsmart/guide-pdf.service";

const CARRIER_SHIPPING_METHODS = new Set(["paqueteexpress", "estafeta"]);

type SaleWithProduct = {
  productId: bigint | number;
  shipmentId?: bigint | number | null;
  quantity: number | null;
  purchaseId?: string | null;
  products: {
    idProduct: bigint | number;
    idProductExt: string | null;
    price: { toString(): string } | number;
    providerId: bigint | number;
  };
  shipments?: {
    idShipment?: bigint | number;
    storeId?: bigint | number | null;
    shipping_method?: string | null;
    trackingNumber?: string | null;
  } | null;
};

type OrderShipment = {
  idShipment: bigint | number;
  storeId?: bigint | number | null;
  shipping_method?: string | null;
  trackingNumber?: string | null;
};

export type DicotechPurchaseItem = {
  code: string;
  quantity: number;
  price: number;
  sucursal: string | null;
  storeId: number;
  idProduct: number;
  idShipment: number | null;
  shippingMethod: string | null;
};

function zegucomStoreName(storeId: number): string | null {
  const entry = Object.entries(DICOTECH_EXTERNAL_STORE_BY_NAME).find(
    ([, id]) => Number(id) === Number(storeId),
  );
  return entry?.[0] ?? null;
}

function resolveSaleShipment(
  sale: SaleWithProduct,
  allShipments: OrderShipment[],
): OrderShipment | null {
  if (sale.shipments?.idShipment != null) {
    return sale.shipments as OrderShipment;
  }

  if (sale.shipmentId != null) {
    const matched = allShipments.find(
      (shipment) =>
        Number(shipment.idShipment) === Number(sale.shipmentId),
    );
    if (matched) {
      return matched;
    }
  }

  return allShipments[0] ?? null;
}

export async function buildDicotechPurchaseItems(
  sales: SaleWithProduct[],
  allShipments: OrderShipment[],
): Promise<DicotechPurchaseItem[]> {
  logDicotechService("buildDicotechPurchaseItems", "in", {
    salesCount: sales.length,
  });

  const dicotechSales = sales.filter(
    (sale) => 
      Number(sale.products.providerId) === DICOTECH_PROVIDER_ID &&
      (!sale.purchaseId || sale.purchaseId.trim() === "")
  );

  if (dicotechSales.length === 0) {
    logDicotechService("buildDicotechPurchaseItems", "out", { items: [] });
    return [];
  }

  const items: DicotechPurchaseItem[] = [];

  for (const sale of dicotechSales) {
    const shipment = resolveSaleShipment(sale, allShipments);
    const zegucomStoreId = await resolveDicotechZegucomStoreId(
      shipment?.storeId ?? null,
    );

    if (zegucomStoreId == null || zegucomStoreId <= 0) {
      logDicotechService("buildDicotechPurchaseItems", "error", {
        productId: Number(sale.productId),
        idProductExt: sale.products.idProductExt,
        shipmentStoreId: shipment?.storeId ?? null,
        message:
          "No se pudo resolver el store Zegucom (30/34). No se enviará create-purchase con store 0.",
      });
      continue;
    }

    const code = String(sale.products.idProductExt ?? "").trim();
    const quantity = Number(sale.quantity);

    if (!code) {
      logDicotechService("buildDicotechPurchaseItems", "error", {
        productId: Number(sale.productId),
        message:
          "Falta idProductExt (code) para create-purchase; se omite la línea.",
      });
      continue;
    }

    if (!Number.isFinite(quantity) || quantity < 1) {
      logDicotechService("buildDicotechPurchaseItems", "error", {
        productId: Number(sale.productId),
        code,
        quantity,
        message:
          "quantity inválida para create-purchase (debe ser >= 1); se omite la línea.",
      });
      continue;
    }

    // Zegucom exige price sin IVA = products_providers.price (nunca products.price retail).
    const findPriceOrigin = await prisma.products_providers.findFirst({
      where: {
        idProductExt: code,
        providerId: DICOTECH_PROVIDER_ID,
      },
      select: { price: true },
    });

    const providerPrice = Number(findPriceOrigin?.price);
    if (!Number.isFinite(providerPrice) || providerPrice <= 0) {
      logDicotechService("buildDicotechPurchaseItems", "error", {
        productId: Number(sale.productId),
        code,
        providerPrice: findPriceOrigin?.price ?? null,
        message:
          "No hay products_providers.price (sin IVA) para create-purchase; se omite la línea.",
      });
      continue;
    }

    items.push({
      code,
      quantity,
      price: providerPrice,
      sucursal: zegucomStoreName(zegucomStoreId),
      storeId: zegucomStoreId,
      idProduct: Number(sale.productId),
      idShipment: shipment ? Number(shipment.idShipment) : null,
      shippingMethod: shipment?.shipping_method
        ? String(shipment.shipping_method)
        : null,
    });
  }

  logDicotechService("buildDicotechPurchaseItems", "out", { items });
  return items;
}

type TrackingSyncJob = {
  orderId: number;
  purchaseId: string;
  invoiceId?: string;
  shipment: OrderShipment;
};

function chunkPurchaseItems(
  items: DicotechPurchaseItem[],
): DicotechPurchaseItem[][] {
  const chunks: DicotechPurchaseItem[][] = [];
  for (let i = 0; i < items.length; i += DICOTECH_CREATE_PURCHASE_MAX_ITEMS) {
    chunks.push(items.slice(i, i + DICOTECH_CREATE_PURCHASE_MAX_ITEMS));
  }
  return chunks;
}

function groupPurchaseItemsByStore(
  items: DicotechPurchaseItem[],
): DicotechPurchaseItem[][] {
  const byStore = new Map<number, DicotechPurchaseItem[]>();

  for (const item of items) {
    const storeId = Number(item.storeId);
    const group = byStore.get(storeId) ?? [];
    group.push(item);
    byStore.set(storeId, group);
  }

  const groups: DicotechPurchaseItem[][] = [];
  for (const storeItems of byStore.values()) {
    groups.push(...chunkPurchaseItems(storeItems));
  }

  return groups;
}

function needsCarrierTracking(item: {
  idShipment: number | null;
  shippingMethod: string | null;
}): boolean {
  return (
    item.idShipment != null &&
    item.shippingMethod != null &&
    CARRIER_SHIPPING_METHODS.has(item.shippingMethod)
  );
}

/**
 * Reintenta set-tracking para líneas Dicotech que ya tienen purchaseId
 * (p. ej. create-purchase OK en un intento previo y set-tracking falló).
 */
async function syncTrackingForExistingDicotechPurchases(params: {
  orderId: number;
  sales: SaleWithProduct[];
  shipments: OrderShipment[];
}) {
  const trackingJobs: TrackingSyncJob[] = [];
  const trackingKeys = new Set<string>();
  const purchases: Array<{
    idProduct: number;
    purchaseId?: string;
    invoiceNumber?: string;
    trackingNumber?: string;
  }> = [];

  for (const sale of params.sales) {
    if (Number(sale.products.providerId) !== DICOTECH_PROVIDER_ID) continue;

    const purchaseId = String(sale.purchaseId || "").trim();
    if (!purchaseId) continue;

    const shipment = resolveSaleShipment(sale, params.shipments);
    const idProduct = Number(sale.products.idProduct ?? sale.productId);
    const shippingMethod = shipment?.shipping_method
      ? String(shipment.shipping_method)
      : null;
    const idShipment = shipment ? Number(shipment.idShipment) : null;

    purchases.push({
      idProduct,
      purchaseId,
      ...(shipment?.trackingNumber
        ? { trackingNumber: String(shipment.trackingNumber) }
        : {}),
    });

    if (
      !needsCarrierTracking({
        idShipment,
        shippingMethod,
      }) ||
      !shipment
    ) {
      continue;
    }

    const trackingKey = `${purchaseId}:${shipment.idShipment}`;
    if (trackingKeys.has(trackingKey)) continue;
    trackingKeys.add(trackingKey);

    trackingJobs.push({
      orderId: params.orderId,
      purchaseId,
      shipment,
    });
  }

  if (trackingJobs.length === 0) {
    return { attempted: false as const, failed: false, purchases };
  }

  try {
    const synced = await syncDicotechCarrierTrackingBatch(trackingJobs);
    const trackingMap = new Map<string, string>();
    for (const entry of synced) {
      trackingMap.set(
        `${entry.purchaseId}:${entry.idShipment}`,
        entry.trackingNumber,
      );
    }

    for (const purchase of purchases) {
      if (!purchase.purchaseId) continue;
      const sale = params.sales.find(
        (entry) =>
          Number(entry.products.idProduct ?? entry.productId) ===
          purchase.idProduct,
      );
      const shipment = sale
        ? resolveSaleShipment(sale, params.shipments)
        : null;
      if (!shipment) continue;
      const trackingNumber = trackingMap.get(
        `${purchase.purchaseId}:${Number(shipment.idShipment)}`,
      );
      if (trackingNumber) {
        purchase.trackingNumber = trackingNumber;
      }
    }

    return { attempted: true as const, failed: false, purchases };
  } catch (error) {
    logDicotechService("syncTrackingForExistingDicotechPurchases", "error", {
      orderId: params.orderId,
      error: error instanceof Error ? error.message : error,
    });
    return { attempted: true as const, failed: true, purchases };
  }
}

async function syncDicotechCarrierTrackingBatch(jobs: TrackingSyncJob[]) {
  if (jobs.length === 0) {
    return [];
  }

  logDicotechService("syncDicotechCarrierTrackingBatch", "in", {
    jobCount: jobs.length,
  });

  const prepared: Array<{
    job: TrackingSyncJob;
    trackingNumber: string;
    pdfBase64: string;
  }> = [];

  for (const job of jobs) {
    const currentShipment = await prisma.shipments.findUnique({
      where: { idShipment: Number(job.shipment.idShipment) },
      select: { trackingNumber: true },
    });

    let trackingNumber =
      String(currentShipment?.trackingNumber || "").trim() || null;

    if (!trackingNumber) {
      let trackingLength = 10;
      const methodStr = String(job.shipment.shipping_method || "").toLowerCase();
      if (methodStr === "paqueteexpress" || methodStr === "paquete express") {
        trackingLength = 12;
      } else if (methodStr === "estafeta") {
        trackingLength = 22;
      }

      trackingNumber = await generateUniqueTrackingNumber(prisma, trackingLength);
      await prisma.shipments.update({
        where: { idShipment: Number(job.shipment.idShipment) },
        data: { trackingNumber },
      });
    }

    const pdfBase64 = await generateShippingGuidePdfBase64({
      trackingNumber,
      orderId: job.orderId,
      carrier: job.shipment.shipping_method || "Generica",
      purchaseId: job.purchaseId,
      ...(job.invoiceId ? { invoiceId: job.invoiceId } : {}),
    });

    prepared.push({ job, trackingNumber, pdfBase64 });
  }

  const setTracking = await postDicotechService<{
    response?: { result?: boolean };
  }>(
    "/services/set-tracking",
    {
      orders: prepared.map(({ job, trackingNumber, pdfBase64 }) => {
        const purchaseId = Number(job.purchaseId);
        if (!Number.isInteger(purchaseId) || purchaseId <= 0) {
          throw new Error(
            `Dicotech set-tracking: purchase_id inválido (${job.purchaseId})`,
          );
        }
        return {
          // Dicotech exige integer; en BD lo guardamos como string.
          purchase_id: purchaseId,
          order_id: String(job.orderId),
          global_b64_pdf: pdfBase64,
          tracking_data: [
            {
              shipping_id: trackingNumber,
              tracking: trackingNumber,
              base64_pdf: pdfBase64,
            },
          ],
        };
      }),
    },
    { operation: "set-tracking" },
  );

  if (setTracking?.response?.result === false) {
    logDicotechService("syncDicotechCarrierTrackingBatch", "error", {
      apiResult: setTracking?.response?.result,
      prepared: prepared.length,
      response: setTracking,
    });
    throw new Error("Dicotech set-tracking rechazó la sincronización de guías");
  }

  for (const { job, trackingNumber } of prepared) {
    await prisma.shipments.update({
      where: { idShipment: Number(job.shipment.idShipment) },
      data: { trackingNumber },
    });
  }

  logDicotechService("syncDicotechCarrierTrackingBatch", "out", {
    apiResult: setTracking?.response?.result,
    synced: prepared.length,
  });

  return prepared.map(({ job, trackingNumber }) => ({
    purchaseId: job.purchaseId,
    idShipment: Number(job.shipment.idShipment),
    trackingNumber,
  }));
}

async function createDicotechPurchaseGroup(params: {
  orderId: number;
  storeId: number;
  items: DicotechPurchaseItem[];
}) {
  return postDicotechService<{
    response?: { data?: Record<string, unknown>; result?: boolean };
  }>(
    "/services/create-purchase",
    {
      order: {
        id: String(params.orderId),
        store: Number(params.storeId),
        // Solo code/quantity/price según docs Zegucom create-purchase.
        // sucursal/storeId/idProduct son metadatos internos (no van en el payload).
        items: params.items.map((item) => ({
          code: item.code,
          quantity: item.quantity,
          price: item.price,
        })),
      },
    },
    { operation: "create-purchase" },
  );
}

export async function createDicotechPurchasesForOrder(params: {
  orderId: number;
  items: DicotechPurchaseItem[];
  allShipments: OrderShipment[];
}) {
  logDicotechService("createDicotechPurchasesForOrder", "in", {
    orderId: params.orderId,
    itemCount: params.items.length,
    apiCallsEstimated: groupPurchaseItemsByStore(params.items).length,
  });

  const results: Array<{
    idProduct: number;
    purchaseId?: string;
    invoiceNumber?: string;
    trackingNumber?: string;
    raw?: unknown;
  }> = [];

  const trackingJobs: TrackingSyncJob[] = [];
  const trackingKeys = new Set<string>();
  let trackingSyncFailed = false;

  for (const group of groupPurchaseItemsByStore(params.items)) {
    const storeId = Number(group[0]?.storeId ?? 0);

    try {
      const data = await createDicotechPurchaseGroup({
        orderId: params.orderId,
        storeId,
        items: group,
      });

      const purchaseId = data?.response?.data?.purchase_id;
      if (!purchaseId) {
        const apiMessage =
          (data as { response?: { message?: unknown } })?.response?.message ??
          "Dicotech no devolvió purchase_id";
        logDicotechService("createDicotechPurchasesForOrder", "error", {
          orderId: params.orderId,
          storeId,
          codes: group.map((item) => item.code),
          idProducts: group.map((item) => item.idProduct),
          error: apiMessage,
          response: data,
        });
        for (const item of group) {
          results.push({ idProduct: item.idProduct, raw: data });
        }
        continue;
      }

      const invoiceNumber = String(data.response?.data?.invoice_number ?? "");

      for (const item of group) {
        await prisma.sales.updateMany({
          where: {
            orderId: Number(params.orderId),
            productId: Number(item.idProduct),
          },
          data: {
            shipmentId: item.idShipment ? Number(item.idShipment) : 0,
            purchaseId: String(purchaseId),
            invoiceNumber,
          },
        });

        if (needsCarrierTracking(item)) {
          const shipment =
            params.allShipments.find(
              (entry) => Number(entry.idShipment) === Number(item.idShipment),
            ) ??
            ({
              idShipment: item.idShipment,
              shipping_method: item.shippingMethod,
            } as OrderShipment);

          const trackingKey = `${purchaseId}:${shipment.idShipment}`;
          if (!trackingKeys.has(trackingKey)) {
            trackingKeys.add(trackingKey);
            trackingJobs.push({
              orderId: params.orderId,
              purchaseId: String(purchaseId),
              ...(invoiceNumber ? { invoiceId: String(invoiceNumber) } : {}),
              shipment,
            });
          }
        }

        results.push({
          idProduct: item.idProduct,
          purchaseId: String(purchaseId),
          invoiceNumber,
          raw: data,
        });
      }
    } catch (error) {
      logDicotechService("createDicotechPurchasesForOrder", "error", {
        orderId: params.orderId,
        storeId,
        idProducts: group.map((item) => item.idProduct),
        error: error instanceof Error ? error.message : error,
      });

      for (const item of group) {
        results.push({
          idProduct: item.idProduct,
          raw: {
            error: error instanceof Error ? error.message : error,
          },
        });
      }
    }
  }

  if (trackingJobs.length > 0) {
    try {
      const synced = await syncDicotechCarrierTrackingBatch(trackingJobs);
      const trackingMap = new Map<string, string>();

      for (const entry of synced) {
        trackingMap.set(
          `${entry.purchaseId}:${entry.idShipment}`,
          entry.trackingNumber,
        );
      }

      for (const result of results) {
        if (!result.purchaseId) continue;

        const item = params.items.find(
          (entry) => entry.idProduct === result.idProduct,
        );
        if (!item || !needsCarrierTracking(item)) continue;

        const trackingNumber = trackingMap.get(
          `${result.purchaseId}:${item.idShipment}`,
        );
        if (trackingNumber) {
          result.trackingNumber = trackingNumber;
        }
      }
    } catch (error) {
      trackingSyncFailed = true;
      logDicotechService("syncDicotechCarrierTrackingBatch", "error", {
        orderId: params.orderId,
        error: error instanceof Error ? error.message : error,
      });
    }
  }

  logDicotechService("createDicotechPurchasesForOrder", "out", {
    orderId: params.orderId,
    results,
    trackingSyncFailed,
  });

  return { purchases: results, trackingSyncFailed };
}

export async function fulfillDicotechOrderFromSales(params: {
  orderId: number;
  sales: SaleWithProduct[];
  shipments: OrderShipment[];
}) {
  logDicotechService("fulfillDicotechOrderFromSales", "in", {
    orderId: params.orderId,
    salesCount: params.sales.length,
  });

  const items = await buildDicotechPurchaseItems(
    params.sales,
    params.shipments,
  );

  if (items.length === 0) {
    const trackingOnly = await syncTrackingForExistingDicotechPurchases({
      orderId: params.orderId,
      sales: params.sales,
      shipments: params.shipments,
    });

    if (!trackingOnly.attempted) {
      logDicotechService("fulfillDicotechOrderFromSales", "out", {
        orderId: params.orderId,
        skipped: true,
      });
      return {
        orderId: params.orderId,
        skipped: true as const,
        purchases: [],
        trackingSyncFailed: false,
      };
    }

    const result = {
      orderId: params.orderId,
      purchases: trackingOnly.purchases,
      trackingSyncFailed: trackingOnly.failed,
      trackingOnlyRetry: true as const,
    };
    logDicotechService("fulfillDicotechOrderFromSales", "out", result);
    return result;
  }

  const { purchases, trackingSyncFailed } = await createDicotechPurchasesForOrder({
    orderId: params.orderId,
    items,
    allShipments: params.shipments,
  });

  const result = {
    orderId: params.orderId,
    purchases,
    trackingSyncFailed,
  };

  logDicotechService("fulfillDicotechOrderFromSales", "out", result);
  return result;
}
