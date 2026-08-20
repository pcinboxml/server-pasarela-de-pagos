import { prisma } from "../db/prismaClient";
import { orderHasDicotechProducts } from "@pcinbox/core";
import { processDicotechOrderAfterPayment } from "./dicotech/process-order-after-payment";
import { logDicotechService } from "../utils/dicotech-logger.util";

export type RetryDicotechPostPaymentResult = {
  orderId: number;
  dicotech: Awaited<ReturnType<typeof processDicotechOrderAfterPayment>>;
};

/**
 * Reintento manual (admin) del fulfill Dicotech post-pago:
 * create-purchase pendiente y/o set-tracking con purchaseId ya existente.
 */
export async function retryDicotechPostPayment(
  orderId: number,
): Promise<RetryDicotechPostPaymentResult> {
  const id = Number(orderId);
  if (!Number.isFinite(id) || id <= 0) {
    throw new Error("idOrder inválido");
  }

  const sales = await prisma.sales.findMany({
    where: { orderId: id },
    include: { products: true, shipments: true },
  });

  if (sales.length === 0) {
    throw new Error(`Orden ${id} sin ventas`);
  }

  if (!orderHasDicotechProducts(sales)) {
    throw new Error(`Orden ${id} no tiene productos Dicotech`);
  }

  const paidLine = sales.some((sale) => String(sale.status) === "paid");
  if (!paidLine) {
    throw new Error(
      `Orden ${id} no tiene líneas pagadas; no se reintenta Dicotech`,
    );
  }

  const shipments = await prisma.shipments.findMany({
    where: { orderId: id },
  });

  logDicotechService("retryDicotechPostPayment", "in", {
    orderId: id,
    salesCount: sales.length,
  });

  const dicotech = await processDicotechOrderAfterPayment(id, sales, shipments);

  logDicotechService("retryDicotechPostPayment", "out", {
    orderId: id,
    ok: dicotech.ok,
    error: "error" in dicotech ? dicotech.error : undefined,
  });

  return { orderId: id, dicotech };
}
