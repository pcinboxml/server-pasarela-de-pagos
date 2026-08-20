import { assignCarrierTrackingNumbersForOrder } from "./shipment-tracking.service";
import {
  orderHasDicotechProducts,
  orderHasTechsmartProducts,
} from "@pcinbox/core";
import { processDicotechOrderAfterPayment } from "./dicotech/process-order-after-payment";
import { processTechSmartOrderAfterPayment } from "./techsmart/process-order-after-payment";
import { notifyOperationalAlertFireAndForget } from "../utils/operational-alert.util";

type SaleRow = {
  productId: bigint | number;
  shipmentId?: bigint | number | null;
  quantity: number | null;
  purchaseId?: string | null;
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

export type ProcessOrderAfterPaymentResult = {
  orderId: number;
  trackingAssigned: boolean;
  dicotech?: Awaited<ReturnType<typeof processDicotechOrderAfterPayment>>;
  techsmart?: Awaited<ReturnType<typeof processTechSmartOrderAfterPayment>>;
};

export async function processOrderAfterPayment(params: {
  orderId: number;
  sales: SaleRow[];
  shipments: ShipmentRow[];
}): Promise<ProcessOrderAfterPaymentResult> {
  const { orderId, sales, shipments } = params;
  const result: ProcessOrderAfterPaymentResult = {
    orderId,
    trackingAssigned: false,
  };

  try {
    await assignCarrierTrackingNumbersForOrder(orderId);
    result.trackingAssigned = true;
  } catch (trackingError) {
    console.error(
      "Error al asignar números de guía para la orden:",
      orderId,
      trackingError,
    );
  }

  if (orderHasDicotechProducts(sales)) {
    try {
      const dicoResult = await processDicotechOrderAfterPayment(
        orderId,
        sales,
        shipments,
      );
      result.dicotech = dicoResult;

      if (!dicoResult.ok) {
        const isTrackingFailure =
          "trackingSyncFailed" in dicoResult && dicoResult.trackingSyncFailed;
        console.warn(
          `[dicotech] Post-pago incompleto para orden ${orderId}; pago y BD registrados.`,
          dicoResult,
        );
        notifyOperationalAlertFireAndForget({
          level: isTrackingFailure ? "warning" : "error",
          context: isTrackingFailure
            ? "dicotech-set-tracking"
            : "dicotech-post-payment",
          message: isTrackingFailure
            ? `Dicotech set-tracking falló para orden ${orderId}`
            : `Post-pago Dicotech incompleto para orden ${orderId}`,
          details: dicoResult,
          dedupeKey: isTrackingFailure
            ? `dicotech-set-tracking:${orderId}`
            : `dicotech-post-payment:${orderId}`,
        });
      }
    } catch (error: unknown) {
      console.error(
        "Error inesperado en lógica post-transacción con Dicotech:",
        error instanceof Error ? error.message : error,
      );
      notifyOperationalAlertFireAndForget({
        level: "error",
        context: "dicotech-post-payment",
        message: `Error inesperado post-pago Dicotech orden ${orderId}`,
        details: error instanceof Error ? error.message : error,
        dedupeKey: `dicotech-post-payment-unexpected:${orderId}`,
      });
    }
  }

  if (orderHasTechsmartProducts(sales)) {
    const tsResult = await processTechSmartOrderAfterPayment(orderId);
    result.techsmart = tsResult;

    if (tsResult.deferred) {
      console.log(
        `[techsmart] Orden ${orderId} pagada; procesamiento manual en pcinbox_admin.`,
      );
    } else if (!tsResult.ok) {
      console.warn(
        `[techsmart] Post-pago incompleto para orden ${orderId}; pago y BD registrados.`,
        tsResult,
      );
    }
  }

  return result;
}
