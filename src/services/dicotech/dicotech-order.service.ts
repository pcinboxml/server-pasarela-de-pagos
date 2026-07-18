import { prisma } from "../../db/prismaClient";
import {
  DICOTECH_PROVIDER_ID,
  DICOTECH_CREATE_PURCHASE_MAX_ITEMS,
} from "../../constants/dicotech.constants";
import { getDicotechBranches } from "../../config/dicotech";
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

function getZegucomStoreIdMap(): Record<string, number> {
  return { santafe: 34, leon2: 30 };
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

  const slcBranches = await prisma.branches.findMany();
  const providerBranches = slcBranches
    .filter((branch) => Number(branch.providerId) === DICOTECH_PROVIDER_ID)
    .reduce(
      (acc, branch) => {
        if (branch.name) {
          acc[branch.name] = branch;
        }
        return acc;
      },
      {} as Record<string, (typeof slcBranches)[0]>,
    );

  const storeIdMap = getZegucomStoreIdMap();
  const preferredBranchNames = ["santafe", "leon2"];

  const items: DicotechPurchaseItem[] = [];

  for (const sale of dicotechSales) {
    const shipment = resolveSaleShipment(sale, allShipments);
    const storeIdFromShipment = Number(shipment?.storeId ?? 0);

    let branch = getDicotechBranches()?.find(
      (bd) =>
        Number(bd.id) === storeIdFromShipment &&
        preferredBranchNames.includes(bd.name),
    );

    if (!branch) {
      branch = getDicotechBranches()?.find(
        (bd) => Number(bd.id) === storeIdFromShipment,
      );
    }

    if (!branch) {
      branch = getDicotechBranches()?.find(
        (bd) => providerBranches[bd.name],
      );
    }

    const findPriceOrigin = await prisma.products_providers.findFirst({
      where: {
        idProductExt: String(sale.products.idProductExt ?? ""),
        providerId: DICOTECH_PROVIDER_ID,
      },
    });

    items.push({
      code: String(sale.products.idProductExt),
      quantity: Number(sale.quantity),
      price: findPriceOrigin
        ? Number(findPriceOrigin.price)
        : Number(sale.products.price),
      sucursal: branch?.name ?? null,
      storeId: storeIdMap[branch?.name || ""] || branch?.id || 0,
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

function needsCarrierTracking(item: DicotechPurchaseItem): boolean {
  return (
    item.idShipment != null &&
    item.shippingMethod != null &&
    CARRIER_SHIPPING_METHODS.has(item.shippingMethod)
  );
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
      orders: prepared.map(({ job, trackingNumber, pdfBase64 }) => ({
        purchase_id: job.purchaseId,
        order_id: String(job.orderId),
        global_b64_pdf: "0",
        tracking_data: [
          {
            shipping_id: trackingNumber,
            tracking: trackingNumber,
            base64_pdf: pdfBase64,
          },
        ],
      })),
    },
    { operation: "set-tracking" },
  );

  if (setTracking?.response?.result !== false) {
    for (const { job, trackingNumber } of prepared) {
      await prisma.shipments.update({
        where: { idShipment: Number(job.shipment.idShipment) },
        data: { trackingNumber },
      });
    }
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
        items: params.items.map((item) => ({
          code: item.code,
          quantity: item.quantity,
          price: item.price,
          sucursal: item.sucursal,
          storeId: item.storeId,
          idProduct: item.idProduct,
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
        logDicotechService("createDicotechPurchasesForOrder", "error", {
          orderId: params.orderId,
          storeId,
          idProducts: group.map((item) => item.idProduct),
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
      logDicotechService("syncDicotechCarrierTrackingBatch", "error", {
        orderId: params.orderId,
        error: error instanceof Error ? error.message : error,
      });
    }
  }

  logDicotechService("createDicotechPurchasesForOrder", "out", {
    orderId: params.orderId,
    results,
  });

  return results;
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
    logDicotechService("fulfillDicotechOrderFromSales", "out", {
      orderId: params.orderId,
      skipped: true,
    });
    return { orderId: params.orderId, skipped: true as const, purchases: [] };
  }

  const purchases = await createDicotechPurchasesForOrder({
    orderId: params.orderId,
    items,
    allShipments: params.shipments,
  });

  const result = {
    orderId: params.orderId,
    purchases,
  };

  logDicotechService("fulfillDicotechOrderFromSales", "out", result);
  return result;
}
