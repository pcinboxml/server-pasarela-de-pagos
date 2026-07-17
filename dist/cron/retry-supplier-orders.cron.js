"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.retrySupplierOrders = retrySupplierOrders;
exports.startRetrySupplierOrdersCron = startRetrySupplierOrdersCron;
exports.stopRetrySupplierOrdersCron = stopRetrySupplierOrdersCron;
const prismaClient_1 = require("../db/prismaClient");
const process_order_after_payment_1 = require("../services/techsmart/process-order-after-payment");
const process_order_after_payment_2 = require("../services/dicotech/process-order-after-payment");
const dicotech_constants_1 = require("../constants/dicotech.constants");
const RETRY_INTERVAL_MS = 5 * 60 * 1000; // 5 minutos
let cronInterval = null;
let isRunning = false;
async function retrySupplierOrders() {
    if (isRunning)
        return;
    isRunning = true;
    try {
        await retryTechSmartOrders();
        await retryDicotechOrders();
    }
    catch (error) {
        console.error("[cron][retry-supplier-orders] Error inesperado en el CRON de reintento:", error instanceof Error ? error.message : error);
    }
    finally {
        isRunning = false;
    }
}
async function retryTechSmartOrders() {
    const pendingTechSmartOrders = await prismaClient_1.prisma.techsmart_orders.findMany({
        where: { status: "pending" },
        select: { idOrder: true },
    });
    if (pendingTechSmartOrders.length === 0)
        return;
    console.log(`[cron][retry-supplier-orders] Encontradas ${pendingTechSmartOrders.length} órdenes TechSmart pendientes.`);
    for (const tsOrder of pendingTechSmartOrders) {
        try {
            console.log(`[cron][retry-supplier-orders] Reintentando TechSmart para la orden ${tsOrder.idOrder}...`);
            await (0, process_order_after_payment_1.processTechSmartOrderAfterPayment)(Number(tsOrder.idOrder));
        }
        catch (error) {
            console.error(`[cron][retry-supplier-orders] Falló el reintento TechSmart para la orden ${tsOrder.idOrder}:`, error instanceof Error ? error.message : error);
        }
    }
}
async function retryDicotechOrders() {
    const pendingDicotechSales = await prismaClient_1.prisma.sales.findMany({
        where: {
            status: "paid",
            purchaseId: null,
            products: {
                providerId: dicotech_constants_1.DICOTECH_PROVIDER_ID,
            },
        },
        include: {
            products: true,
            shipments: true,
        },
    });
    if (pendingDicotechSales.length === 0)
        return;
    const salesByOrder = new Map();
    for (const sale of pendingDicotechSales) {
        const orderId = Number(sale.orderId);
        if (!salesByOrder.has(orderId)) {
            salesByOrder.set(orderId, []);
        }
        salesByOrder.get(orderId).push(sale);
    }
    console.log(`[cron][retry-supplier-orders] Encontradas ${salesByOrder.size} órdenes Dicotech con productos pendientes.`);
    for (const [orderId, sales] of salesByOrder.entries()) {
        try {
            const shipments = await prismaClient_1.prisma.shipments.findMany({
                where: { orderId },
            });
            console.log(`[cron][retry-supplier-orders] Reintentando Dicotech para la orden ${orderId}...`);
            await (0, process_order_after_payment_2.processDicotechOrderAfterPayment)(orderId, sales, shipments);
        }
        catch (error) {
            console.error(`[cron][retry-supplier-orders] Falló el reintento Dicotech para la orden ${orderId}:`, error instanceof Error ? error.message : error);
        }
    }
}
function startRetrySupplierOrdersCron() {
    if (cronInterval)
        return;
    // Arrancar inmediatamente después de 10s (para dar tiempo de startup)
    setTimeout(() => {
        retrySupplierOrders().catch(console.error);
    }, 10000);
    // Ejecutar periódicamente cada 5 minutos
    cronInterval = setInterval(() => {
        retrySupplierOrders().catch(console.error);
    }, RETRY_INTERVAL_MS);
    console.log(`[cron][retry-supplier-orders] CRON activado (intervalo de ${RETRY_INTERVAL_MS / 1000}s).`);
}
function stopRetrySupplierOrdersCron() {
    if (cronInterval) {
        clearInterval(cronInterval);
        cronInterval = null;
        console.log("[cron][retry-supplier-orders] CRON detenido.");
    }
}
//# sourceMappingURL=retry-supplier-orders.cron.js.map