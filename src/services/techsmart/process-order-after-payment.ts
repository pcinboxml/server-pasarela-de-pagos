import { logTechSmartService } from "../../utils/techsmart-logger.util";
import { orderHasTechsmartProducts } from "@pcinbox/core";

export {
  orderHasTechsmartProducts as orderHasTechSmartProducts,
  orderHasTechsmartProducts,
};

/**
 * Tras el pago del cliente NO se envía pedido/guía a TechSmart.
 * Ese flujo lo ejecuta pcinbox_admin (Generar pedido → Vincular guía → Facturar).
 */
export async function processTechSmartOrderAfterPayment(idOrder: number) {
  logTechSmartService("processTechSmartOrderAfterPayment", "in", { idOrder });

  const result = {
    ok: true as const,
    deferred: true as const,
    idOrder,
    message:
      "Pedido TechSmart pendiente de procesar en pcinbox_admin (no se envía al WS al pagar).",
  };

  logTechSmartService("processTechSmartOrderAfterPayment", "out", result);
  return result;
}
