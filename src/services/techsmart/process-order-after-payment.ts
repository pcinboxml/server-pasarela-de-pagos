import { TECHSMART_PROVIDER_ID } from "../../constants/techsmart.constants";
import { generarPedidoFromOrder } from "./techsmart-order.service";
import { logTechSmartService } from "../../utils/techsmart-logger.util";

export async function processTechSmartOrderAfterPayment(idOrder: number) {
  logTechSmartService("processTechSmartOrderAfterPayment", "in", { idOrder });

  try {
    const result = await generarPedidoFromOrder(Number(idOrder), {
      failSilently: true,
    });
    logTechSmartService("processTechSmartOrderAfterPayment", "out", result);
    return { ok: true as const, result };
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Error post-pago TechSmart";

    logTechSmartService("processTechSmartOrderAfterPayment", "error", {
      idOrder,
      message,
    });

    return { ok: false as const, idOrder, error: message };
  }
}

export function orderHasTechSmartProducts(
  sales: Array<{ products?: { providerId?: bigint | number | null } | null }>,
): boolean {
  return sales.some(
    (sale) => Number(sale.products?.providerId) === TECHSMART_PROVIDER_ID,
  );
}
