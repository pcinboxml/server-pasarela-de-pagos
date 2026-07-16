import { prisma } from "../db/prismaClient";
import { processTechSmartOrderAfterPayment } from "../services/techsmart/process-order-after-payment";
import { processDicotechOrderAfterPayment } from "../services/dicotech/process-order-after-payment";
import { DICOTECH_PROVIDER_ID } from "../constants/dicotech.constants";

const RETRY_INTERVAL_MS = 5 * 60 * 1000; // 5 minutos

let cronInterval: NodeJS.Timeout | null = null;
let isRunning = false;

export async function retrySupplierOrders() {
  if (isRunning) return;
  isRunning = true;

  try {
    await retryTechSmartOrders();
    await retryDicotechOrders();
  } catch (error) {
    console.error(
      "[cron][retry-supplier-orders] Error inesperado en el CRON de reintento:",
      error instanceof Error ? error.message : error,
    );
  } finally {
    isRunning = false;
  }
}

async function retryTechSmartOrders() {
  const pendingTechSmartOrders = await prisma.techsmart_orders.findMany({
    where: { status: "pending" },
    select: { idOrder: true },
  });

  if (pendingTechSmartOrders.length === 0) return;

  console.log(
    `[cron][retry-supplier-orders] Encontradas ${pendingTechSmartOrders.length} órdenes TechSmart pendientes.`,
  );

  for (const tsOrder of pendingTechSmartOrders) {
    try {
      console.log(
        `[cron][retry-supplier-orders] Reintentando TechSmart para la orden ${tsOrder.idOrder}...`,
      );
      await processTechSmartOrderAfterPayment(Number(tsOrder.idOrder));
    } catch (error) {
      console.error(
        `[cron][retry-supplier-orders] Falló el reintento TechSmart para la orden ${tsOrder.idOrder}:`,
        error instanceof Error ? error.message : error,
      );
    }
  }
}

async function retryDicotechOrders() {
  const pendingDicotechSales = await prisma.sales.findMany({
    where: {
      status: "paid",
      purchaseId: null,
      products: {
        providerId: DICOTECH_PROVIDER_ID,
      },
    },
    include: {
      products: true,
      shipments: true,
    },
  });

  if (pendingDicotechSales.length === 0) return;

  const salesByOrder = new Map<number, typeof pendingDicotechSales>();
  for (const sale of pendingDicotechSales) {
    const orderId = Number(sale.orderId);
    if (!salesByOrder.has(orderId)) {
      salesByOrder.set(orderId, []);
    }
    salesByOrder.get(orderId)!.push(sale);
  }

  console.log(
    `[cron][retry-supplier-orders] Encontradas ${salesByOrder.size} órdenes Dicotech con productos pendientes.`,
  );

  for (const [orderId, sales] of salesByOrder.entries()) {
    try {
      const shipments = await prisma.shipments.findMany({
        where: { orderId },
      });

      console.log(
        `[cron][retry-supplier-orders] Reintentando Dicotech para la orden ${orderId}...`,
      );
      await processDicotechOrderAfterPayment(orderId, sales, shipments);
    } catch (error) {
      console.error(
        `[cron][retry-supplier-orders] Falló el reintento Dicotech para la orden ${orderId}:`,
        error instanceof Error ? error.message : error,
      );
    }
  }
}

export function startRetrySupplierOrdersCron() {
  if (cronInterval) return;

  // Arrancar inmediatamente después de 10s (para dar tiempo de startup)
  setTimeout(() => {
    retrySupplierOrders().catch(console.error);
  }, 10000);

  // Ejecutar periódicamente cada 5 minutos
  cronInterval = setInterval(() => {
    retrySupplierOrders().catch(console.error);
  }, RETRY_INTERVAL_MS);

  console.log(
    `[cron][retry-supplier-orders] CRON activado (intervalo de ${
      RETRY_INTERVAL_MS / 1000
    }s).`,
  );
}

export function stopRetrySupplierOrdersCron() {
  if (cronInterval) {
    clearInterval(cronInterval);
    cronInterval = null;
    console.log("[cron][retry-supplier-orders] CRON detenido.");
  }
}
