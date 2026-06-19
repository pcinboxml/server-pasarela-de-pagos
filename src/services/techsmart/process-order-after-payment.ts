import { TECHSMART_PROVIDER_ID } from "../../constants/techsmart.constants";
import { generarPedidoFromOrder } from "./techsmart-order.service";

export async function processTechSmartOrderAfterPayment(idOrder: number) {
  return generarPedidoFromOrder(Number(idOrder));
}

export function orderHasTechSmartProducts(
  sales: Array<{ products?: { providerId?: bigint | number | null } | null }>,
): boolean {
  return sales.some(
    (sale) => Number(sale.products?.providerId) === TECHSMART_PROVIDER_ID,
  );
}
