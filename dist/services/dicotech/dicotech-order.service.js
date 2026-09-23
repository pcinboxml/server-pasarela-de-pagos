"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.buildDicotechPurchaseItems = buildDicotechPurchaseItems;
exports.createDicotechPurchasesForOrder = createDicotechPurchasesForOrder;
exports.fulfillDicotechOrderFromSales = fulfillDicotechOrderFromSales;
const prismaClient_1 = require("../../db/prismaClient");
const dicotech_constants_1 = require("../../constants/dicotech.constants");
const branches_service_1 = require("../branches.service");
const utils_1 = require("../utils");
const dicotech_logger_util_1 = require("../../utils/dicotech-logger.util");
const dicotech_api_service_1 = require("./dicotech-api.service");
const guide_pdf_service_1 = require("../techsmart/guide-pdf.service");
const CARRIER_SHIPPING_METHODS = new Set(["paqueteexpress", "estafeta"]);
function zegucomStoreName(storeId) {
    const entry = Object.entries(branches_service_1.DICOTECH_EXTERNAL_STORE_BY_NAME).find(([, id]) => Number(id) === Number(storeId));
    return entry?.[0] ?? null;
}
function resolveSaleShipment(sale, allShipments) {
    if (sale.shipments?.idShipment != null) {
        return sale.shipments;
    }
    if (sale.shipmentId != null) {
        const matched = allShipments.find((shipment) => Number(shipment.idShipment) === Number(sale.shipmentId));
        if (matched) {
            return matched;
        }
    }
    return allShipments[0] ?? null;
}
async function buildDicotechPurchaseItems(sales, allShipments) {
    (0, dicotech_logger_util_1.logDicotechService)("buildDicotechPurchaseItems", "in", {
        salesCount: sales.length,
    });
    const dicotechSales = sales.filter((sale) => Number(sale.products.providerId) === dicotech_constants_1.DICOTECH_PROVIDER_ID &&
        (!sale.purchaseId || sale.purchaseId.trim() === ""));
    if (dicotechSales.length === 0) {
        (0, dicotech_logger_util_1.logDicotechService)("buildDicotechPurchaseItems", "out", { items: [] });
        return [];
    }
    const items = [];
    for (const sale of dicotechSales) {
        const shipment = resolveSaleShipment(sale, allShipments);
        const zegucomStoreId = await (0, branches_service_1.resolveDicotechZegucomStoreId)(shipment?.storeId ?? null);
        if (zegucomStoreId == null || zegucomStoreId <= 0) {
            (0, dicotech_logger_util_1.logDicotechService)("buildDicotechPurchaseItems", "error", {
                productId: Number(sale.productId),
                idProductExt: sale.products.idProductExt,
                shipmentStoreId: shipment?.storeId ?? null,
                message: "No se pudo resolver el store Zegucom (30/34). No se enviará create-purchase con store 0.",
            });
            continue;
        }
        const findPriceOrigin = await prismaClient_1.prisma.products_providers.findFirst({
            where: {
                idProductExt: String(sale.products.idProductExt ?? ""),
                providerId: dicotech_constants_1.DICOTECH_PROVIDER_ID,
            },
        });
        items.push({
            code: String(sale.products.idProductExt),
            quantity: Number(sale.quantity),
            price: findPriceOrigin
                ? Number(findPriceOrigin.price)
                : Number(sale.products.price),
            sucursal: zegucomStoreName(zegucomStoreId),
            storeId: zegucomStoreId,
            idProduct: Number(sale.productId),
            idShipment: shipment ? Number(shipment.idShipment) : null,
            shippingMethod: shipment?.shipping_method
                ? String(shipment.shipping_method)
                : null,
        });
    }
    (0, dicotech_logger_util_1.logDicotechService)("buildDicotechPurchaseItems", "out", { items });
    return items;
}
function chunkPurchaseItems(items) {
    const chunks = [];
    for (let i = 0; i < items.length; i += dicotech_constants_1.DICOTECH_CREATE_PURCHASE_MAX_ITEMS) {
        chunks.push(items.slice(i, i + dicotech_constants_1.DICOTECH_CREATE_PURCHASE_MAX_ITEMS));
    }
    return chunks;
}
function groupPurchaseItemsByStore(items) {
    const byStore = new Map();
    for (const item of items) {
        const storeId = Number(item.storeId);
        const group = byStore.get(storeId) ?? [];
        group.push(item);
        byStore.set(storeId, group);
    }
    const groups = [];
    for (const storeItems of byStore.values()) {
        groups.push(...chunkPurchaseItems(storeItems));
    }
    return groups;
}
function needsCarrierTracking(item) {
    return (item.idShipment != null &&
        item.shippingMethod != null &&
        CARRIER_SHIPPING_METHODS.has(item.shippingMethod));
}
/**
 * Reintenta set-tracking para líneas Dicotech que ya tienen purchaseId
 * (p. ej. create-purchase OK en un intento previo y set-tracking falló).
 */
async function syncTrackingForExistingDicotechPurchases(params) {
    const trackingJobs = [];
    const trackingKeys = new Set();
    const purchases = [];
    for (const sale of params.sales) {
        if (Number(sale.products.providerId) !== dicotech_constants_1.DICOTECH_PROVIDER_ID)
            continue;
        const purchaseId = String(sale.purchaseId || "").trim();
        if (!purchaseId)
            continue;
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
        if (!needsCarrierTracking({
            idShipment,
            shippingMethod,
        }) ||
            !shipment) {
            continue;
        }
        const trackingKey = `${purchaseId}:${shipment.idShipment}`;
        if (trackingKeys.has(trackingKey))
            continue;
        trackingKeys.add(trackingKey);
        trackingJobs.push({
            orderId: params.orderId,
            purchaseId,
            shipment,
        });
    }
    if (trackingJobs.length === 0) {
        return { attempted: false, failed: false, purchases };
    }
    try {
        const synced = await syncDicotechCarrierTrackingBatch(trackingJobs);
        const trackingMap = new Map();
        for (const entry of synced) {
            trackingMap.set(`${entry.purchaseId}:${entry.idShipment}`, entry.trackingNumber);
        }
        for (const purchase of purchases) {
            if (!purchase.purchaseId)
                continue;
            const sale = params.sales.find((entry) => Number(entry.products.idProduct ?? entry.productId) ===
                purchase.idProduct);
            const shipment = sale
                ? resolveSaleShipment(sale, params.shipments)
                : null;
            if (!shipment)
                continue;
            const trackingNumber = trackingMap.get(`${purchase.purchaseId}:${Number(shipment.idShipment)}`);
            if (trackingNumber) {
                purchase.trackingNumber = trackingNumber;
            }
        }
        return { attempted: true, failed: false, purchases };
    }
    catch (error) {
        (0, dicotech_logger_util_1.logDicotechService)("syncTrackingForExistingDicotechPurchases", "error", {
            orderId: params.orderId,
            error: error instanceof Error ? error.message : error,
        });
        return { attempted: true, failed: true, purchases };
    }
}
async function syncDicotechCarrierTrackingBatch(jobs) {
    if (jobs.length === 0) {
        return [];
    }
    (0, dicotech_logger_util_1.logDicotechService)("syncDicotechCarrierTrackingBatch", "in", {
        jobCount: jobs.length,
    });
    const prepared = [];
    for (const job of jobs) {
        const currentShipment = await prismaClient_1.prisma.shipments.findUnique({
            where: { idShipment: Number(job.shipment.idShipment) },
            select: { trackingNumber: true },
        });
        let trackingNumber = String(currentShipment?.trackingNumber || "").trim() || null;
        if (!trackingNumber) {
            let trackingLength = 10;
            const methodStr = String(job.shipment.shipping_method || "").toLowerCase();
            if (methodStr === "paqueteexpress" || methodStr === "paquete express") {
                trackingLength = 12;
            }
            else if (methodStr === "estafeta") {
                trackingLength = 22;
            }
            trackingNumber = await (0, utils_1.generateUniqueTrackingNumber)(prismaClient_1.prisma, trackingLength);
            await prismaClient_1.prisma.shipments.update({
                where: { idShipment: Number(job.shipment.idShipment) },
                data: { trackingNumber },
            });
        }
        const pdfBase64 = await (0, guide_pdf_service_1.generateShippingGuidePdfBase64)({
            trackingNumber,
            orderId: job.orderId,
            carrier: job.shipment.shipping_method || "Generica",
            purchaseId: job.purchaseId,
            ...(job.invoiceId ? { invoiceId: job.invoiceId } : {}),
        });
        prepared.push({ job, trackingNumber, pdfBase64 });
    }
    const setTracking = await (0, dicotech_api_service_1.postDicotechService)("/services/set-tracking", {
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
    }, { operation: "set-tracking" });
    if (setTracking?.response?.result === false) {
        (0, dicotech_logger_util_1.logDicotechService)("syncDicotechCarrierTrackingBatch", "error", {
            apiResult: setTracking?.response?.result,
            prepared: prepared.length,
            response: setTracking,
        });
        throw new Error("Dicotech set-tracking rechazó la sincronización de guías");
    }
    for (const { job, trackingNumber } of prepared) {
        await prismaClient_1.prisma.shipments.update({
            where: { idShipment: Number(job.shipment.idShipment) },
            data: { trackingNumber },
        });
    }
    (0, dicotech_logger_util_1.logDicotechService)("syncDicotechCarrierTrackingBatch", "out", {
        apiResult: setTracking?.response?.result,
        synced: prepared.length,
    });
    return prepared.map(({ job, trackingNumber }) => ({
        purchaseId: job.purchaseId,
        idShipment: Number(job.shipment.idShipment),
        trackingNumber,
    }));
}
async function createDicotechPurchaseGroup(params) {
    return (0, dicotech_api_service_1.postDicotechService)("/services/create-purchase", {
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
    }, { operation: "create-purchase" });
}
async function createDicotechPurchasesForOrder(params) {
    (0, dicotech_logger_util_1.logDicotechService)("createDicotechPurchasesForOrder", "in", {
        orderId: params.orderId,
        itemCount: params.items.length,
        apiCallsEstimated: groupPurchaseItemsByStore(params.items).length,
    });
    const results = [];
    const trackingJobs = [];
    const trackingKeys = new Set();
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
                const apiMessage = data?.response?.message ??
                    "Dicotech no devolvió purchase_id";
                (0, dicotech_logger_util_1.logDicotechService)("createDicotechPurchasesForOrder", "error", {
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
                await prismaClient_1.prisma.sales.updateMany({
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
                    const shipment = params.allShipments.find((entry) => Number(entry.idShipment) === Number(item.idShipment)) ??
                        {
                            idShipment: item.idShipment,
                            shipping_method: item.shippingMethod,
                        };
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
        }
        catch (error) {
            (0, dicotech_logger_util_1.logDicotechService)("createDicotechPurchasesForOrder", "error", {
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
            const trackingMap = new Map();
            for (const entry of synced) {
                trackingMap.set(`${entry.purchaseId}:${entry.idShipment}`, entry.trackingNumber);
            }
            for (const result of results) {
                if (!result.purchaseId)
                    continue;
                const item = params.items.find((entry) => entry.idProduct === result.idProduct);
                if (!item || !needsCarrierTracking(item))
                    continue;
                const trackingNumber = trackingMap.get(`${result.purchaseId}:${item.idShipment}`);
                if (trackingNumber) {
                    result.trackingNumber = trackingNumber;
                }
            }
        }
        catch (error) {
            trackingSyncFailed = true;
            (0, dicotech_logger_util_1.logDicotechService)("syncDicotechCarrierTrackingBatch", "error", {
                orderId: params.orderId,
                error: error instanceof Error ? error.message : error,
            });
        }
    }
    (0, dicotech_logger_util_1.logDicotechService)("createDicotechPurchasesForOrder", "out", {
        orderId: params.orderId,
        results,
        trackingSyncFailed,
    });
    return { purchases: results, trackingSyncFailed };
}
async function fulfillDicotechOrderFromSales(params) {
    (0, dicotech_logger_util_1.logDicotechService)("fulfillDicotechOrderFromSales", "in", {
        orderId: params.orderId,
        salesCount: params.sales.length,
    });
    const items = await buildDicotechPurchaseItems(params.sales, params.shipments);
    if (items.length === 0) {
        const trackingOnly = await syncTrackingForExistingDicotechPurchases({
            orderId: params.orderId,
            sales: params.sales,
            shipments: params.shipments,
        });
        if (!trackingOnly.attempted) {
            (0, dicotech_logger_util_1.logDicotechService)("fulfillDicotechOrderFromSales", "out", {
                orderId: params.orderId,
                skipped: true,
            });
            return {
                orderId: params.orderId,
                skipped: true,
                purchases: [],
                trackingSyncFailed: false,
            };
        }
        const result = {
            orderId: params.orderId,
            purchases: trackingOnly.purchases,
            trackingSyncFailed: trackingOnly.failed,
            trackingOnlyRetry: true,
        };
        (0, dicotech_logger_util_1.logDicotechService)("fulfillDicotechOrderFromSales", "out", result);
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
    (0, dicotech_logger_util_1.logDicotechService)("fulfillDicotechOrderFromSales", "out", result);
    return result;
}
//# sourceMappingURL=dicotech-order.service.js.map