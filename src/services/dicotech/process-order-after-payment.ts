import { DICOTECH_PROVIDER_ID } from "../../constants/dicotech.constants";
import { logDicotechService } from "../../utils/dicotech-logger.util";
import { fulfillDicotechOrderFromSales } from "./dicotech-order.service";

type SaleRow = {
  productId: bigint | number;
  shipmentId?: bigint | number | null;
  quantity: number | null;
  products?: {
    providerId?: bigint | number | null;
    idProductExt?: string | null;
    price?: { toString(): string } | number;
    idProduct?: bigint | number;
  } | null;
  shipments?: {
    idShipment?: bigint | number;
    storeId?: bigint | number | null;
    shipping_method?: string | null;
    trackingNumber?: string | null;
  } | null;
};

type ShipmentRow = {
  idShipment: bigint | number;
  storeId?: bigint | number | null;
  shipping_method?: string | null;
  trackingNumber?: string | null;
};

export function orderHasDicotechProducts(
  sales: Array<{ products?: { providerId?: bigint | number | null } | null }>,
): boolean {
  return sales.some(
    (sale) => Number(sale.products?.providerId) === DICOTECH_PROVIDER_ID,
  );
}

export async function processDicotechOrderAfterPayment(
  orderId: number,
  sales: SaleRow[],
  shipments: ShipmentRow[],
) {
  logDicotechService("processDicotechOrderAfterPayment", "in", {
    orderId,
    dicotechLines: sales.filter(
      (sale) => Number(sale.products?.providerId) === DICOTECH_PROVIDER_ID,
    ).length,
  });

  if (!orderHasDicotechProducts(sales)) {
    logDicotechService("processDicotechOrderAfterPayment", "out", {
      orderId,
      skipped: true,
    });
    return { ok: true as const, skipped: true as const, orderId };
  }

  try {
    const normalizedSales = sales
      .filter((sale) => sale.products)
      .map((sale) => ({
        productId: sale.productId,
        shipmentId: sale.shipmentId ?? null,
        quantity: sale.quantity,
        products: {
          idProduct: sale.products!.idProduct ?? sale.productId,
          idProductExt: sale.products!.idProductExt ?? null,
          price: sale.products!.price ?? 0,
          providerId: sale.products!.providerId ?? 0,
        },
        shipments: sale.shipments ?? null,
      }));

    const result = await fulfillDicotechOrderFromSales({
      orderId,
      sales: normalizedSales,
      shipments,
    });

    logDicotechService("processDicotechOrderAfterPayment", "out", result);
    return { ok: true as const, ...result };
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Error post-pago Dicotech";

    logDicotechService("processDicotechOrderAfterPayment", "error", {
      orderId,
      message,
    });

    return { ok: false as const, orderId, error: message };
  }
}
