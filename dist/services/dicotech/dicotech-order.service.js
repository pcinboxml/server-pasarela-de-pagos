"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.buildDicotechPurchaseItems = buildDicotechPurchaseItems;
exports.createDicotechPurchasesForOrder = createDicotechPurchasesForOrder;
exports.fulfillDicotechOrderFromSales = fulfillDicotechOrderFromSales;
const prismaClient_1 = require("../../db/prismaClient");
const dicotech_constants_1 = require("../../constants/dicotech.constants");
const dicotech_1 = require("../../config/dicotech");
const utils_1 = require("../utils");
const dicotech_logger_util_1 = require("../../utils/dicotech-logger.util");
const dicotech_api_service_1 = require("./dicotech-api.service");
const guide_pdf_service_1 = require("../techsmart/guide-pdf.service");
const CARRIER_SHIPPING_METHODS = new Set(["paqueteexpress", "estafeta"]);
function getZegucomStoreIdMap() {
    return { santafe: 34, leon2: 30 };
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
    const slcBranches = await prismaClient_1.prisma.branches.findMany();
    const providerBranches = slcBranches
        .filter((branch) => Number(branch.providerId) === dicotech_constants_1.DICOTECH_PROVIDER_ID)
        .reduce((acc, branch) => {
        if (branch.name) {
            acc[branch.name] = branch;
        }
        return acc;
    }, {});
    const storeIdMap = getZegucomStoreIdMap();
    const preferredBranchNames = ["santafe", "leon2"];
    const items = [];
    for (const sale of dicotechSales) {
        const shipment = resolveSaleShipment(sale, allShipments);
        const storeIdFromShipment = Number(shipment?.storeId ?? 0);
        let branch = (0, dicotech_1.getDicotechBranches)()?.find((bd) => Number(bd.id) === storeIdFromShipment &&
            preferredBranchNames.includes(bd.name));
        if (!branch) {
            branch = (0, dicotech_1.getDicotechBranches)()?.find((bd) => Number(bd.id) === storeIdFromShipment);
        }
        if (!branch) {
            branch = (0, dicotech_1.getDicotechBranches)()?.find((bd) => providerBranches[bd.name]);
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
            sucursal: branch?.name ?? null,
            storeId: storeIdMap[branch?.name || ""] || branch?.id || 0,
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
    if (setTracking?.response?.result !== false) {
        for (const { job, trackingNumber } of prepared) {
            await prismaClient_1.prisma.shipments.update({
                where: { idShipment: Number(job.shipment.idShipment) },
                data: { trackingNumber },
            });
        }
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
                (0, dicotech_logger_util_1.logDicotechService)("createDicotechPurchasesForOrder", "error", {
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
            (0, dicotech_logger_util_1.logDicotechService)("syncDicotechCarrierTrackingBatch", "error", {
                orderId: params.orderId,
                error: error instanceof Error ? error.message : error,
            });
        }
    }
    (0, dicotech_logger_util_1.logDicotechService)("createDicotechPurchasesForOrder", "out", {
        orderId: params.orderId,
        results,
    });
    return results;
}
async function fulfillDicotechOrderFromSales(params) {
    (0, dicotech_logger_util_1.logDicotechService)("fulfillDicotechOrderFromSales", "in", {
        orderId: params.orderId,
        salesCount: params.sales.length,
    });
    const items = await buildDicotechPurchaseItems(params.sales, params.shipments);
    if (items.length === 0) {
        (0, dicotech_logger_util_1.logDicotechService)("fulfillDicotechOrderFromSales", "out", {
            orderId: params.orderId,
            skipped: true,
        });
        return { orderId: params.orderId, skipped: true, purchases: [] };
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
    (0, dicotech_logger_util_1.logDicotechService)("fulfillDicotechOrderFromSales", "out", result);
    return result;
}
//# sourceMappingURL=dicotech-order.service.js.map