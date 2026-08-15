"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.buildCheckoutGroupKey = buildCheckoutGroupKey;
exports.parsePurchaseGroupEntries = parsePurchaseGroupEntries;
exports.findPurchaseEntryForProduct = findPurchaseEntryForProduct;
exports.resolveShipmentCostsFromPurchaseData = resolveShipmentCostsFromPurchaseData;
exports.buildShipmentCreateRowsForProductLines = buildShipmentCreateRowsForProductLines;
exports.listCheckoutGroupKeysInOrder = listCheckoutGroupKeysInOrder;
exports.createOrderSalesAndShipments = createOrderSalesAndShipments;
const client_1 = require("@prisma/client");
const prismaClient_1 = require("../db/prismaClient");
const utils_1 = require("./utils");
const SHIPPING_METHODS = new Set(Object.values(client_1.shipments_shipping_method));
function resolveShippingMethod(value) {
    if (value == null || value === "") {
        return null;
    }
    const method = String(value);
    return SHIPPING_METHODS.has(method)
        ? method
        : null;
}
function buildCheckoutGroupKey(storeId, providerId) {
    const normalizedStoreId = storeId == null || storeId === "" || String(storeId) === "null"
        ? "null"
        : String(storeId);
    return `${normalizedStoreId}-${Number(providerId)}`;
}
function parsePurchaseGroupEntries(dataPurchase) {
    return Object.entries(dataPurchase).map(([rawKey, objData]) => {
        const keyParts = rawKey.split("-");
        return {
            storeId: keyParts[0] ?? "null",
            provider: keyParts[1] ?? "0",
            data: (objData ?? {}),
        };
    });
}
function findPurchaseEntryForProduct(purchaseGroups, item) {
    const targetKey = buildCheckoutGroupKey(item.storeId, item.providerId);
    return purchaseGroups.find((entry) => buildCheckoutGroupKey(entry.storeId, entry.provider) === targetKey);
}
function resolveShipmentCostsFromPurchaseData(data) {
    const shippingCost = Math.round(Number(data?.costoEnvioProductByZone ?? 0) * 100) / 100;
    const insuranceCost = Math.round(Number(data?.costoSeguroEnvio ?? 0) * 100) / 100;
    const requireInsurance = data?.wantsInsurance === "si" ||
        data?.seguroEnvio === true ||
        insuranceCost > 0
        ? 1
        : 0;
    return { shippingCost, insuranceCost, requireInsurance };
}
function resolveShipmentAddressId(value) {
    if (value == null || value === "" || value === 0 || value === "0") {
        return null;
    }
    const parsed = Number(value);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}
function buildShipmentCreateRowsForProductLines(params) {
    const seenGroups = new Set();
    const { orderId, products, purchaseGroups, resolveStoreId } = params;
    const rows = [];
    // Un shipment por bloque de /opciones-entrega (store + provider), no por producto.
    for (const item of products) {
        const groupKey = buildCheckoutGroupKey(item.storeId, item.providerId);
        if (seenGroups.has(groupKey))
            continue;
        seenGroups.add(groupKey);
        const purchaseEntry = findPurchaseEntryForProduct(purchaseGroups, item);
        const costs = resolveShipmentCostsFromPurchaseData(purchaseEntry?.data);
        rows.push({
            orderId: Number(orderId),
            addressId: resolveShipmentAddressId(purchaseEntry?.data?.idAddress),
            status: "procesando",
            storeId: resolveStoreId(item),
            shipping_method: resolveShippingMethod(purchaseEntry?.data?.shipping_method),
            createdAt: new Date(),
            requireInsurance: costs.requireInsurance,
            shippingCost: costs.shippingCost,
            insuranceCost: costs.insuranceCost,
        });
    }
    return rows;
}
/** Claves de bloque en el orden en que aparecen los productos (únicas). */
function listCheckoutGroupKeysInOrder(products) {
    const keys = [];
    const seen = new Set();
    for (const item of products) {
        const key = buildCheckoutGroupKey(item.storeId, item.providerId);
        if (seen.has(key))
            continue;
        seen.add(key);
        keys.push(key);
    }
    return keys;
}
async function createOrderSalesAndShipments(params) {
    const { orderId, userId, dataProduct, productMap, purchaseGroups } = params;
    const groupKeysInOrder = [];
    const seenGroupKeys = new Set();
    for (const item of dataProduct) {
        const dbProd = productMap.get(Number(item.idProduct));
        if (!dbProd) {
            throw new Error(`Producto ${item.idProduct} no encontrado al crear ventas/envíos`);
        }
        const groupKey = buildCheckoutGroupKey(item.storeId, dbProd.providerId);
        if (!seenGroupKeys.has(groupKey)) {
            seenGroupKeys.add(groupKey);
            groupKeysInOrder.push(groupKey);
        }
    }
    const shipmentIdByGroupKey = new Map();
    await prismaClient_1.prisma.$transaction(async (tx) => {
        for (const groupKey of groupKeysInOrder) {
            const purchase = purchaseGroups.find((entry) => buildCheckoutGroupKey(entry.storeId, entry.provider) === groupKey);
            const costs = resolveShipmentCostsFromPurchaseData(purchase?.data);
            const storeToken = groupKey.split("-")[0] ?? "null";
            const shipment = await tx.shipments.create({
                data: {
                    orderId,
                    addressId: resolveShipmentAddressId(purchase?.data?.idAddress),
                    status: "procesando",
                    storeId: (0, utils_1.normalizeStoreId)(storeToken === "null" ? null : storeToken),
                    shipping_method: resolveShippingMethod(purchase?.data?.shipping_method),
                    createdAt: new Date(),
                    requireInsurance: costs.requireInsurance,
                    shippingCost: costs.shippingCost,
                    insuranceCost: costs.insuranceCost,
                },
            });
            shipmentIdByGroupKey.set(groupKey, Number(shipment.idShipment));
        }
        await tx.sales.createMany({
            data: dataProduct.map((item) => {
                const dbProd = productMap.get(Number(item.idProduct));
                const groupKey = buildCheckoutGroupKey(item.storeId, dbProd.providerId);
                const unitPrice = Number(dbProd.price);
                return {
                    productId: Number(item.idProduct),
                    orderId,
                    userId,
                    quantity: Number(item.quantity),
                    total: unitPrice * Number(item.quantity),
                    status: "pending",
                    shipmentId: shipmentIdByGroupKey.get(groupKey) ?? null,
                };
            }),
        });
    });
    const [shipments, sales] = await Promise.all([
        prismaClient_1.prisma.shipments.findMany({ where: { orderId } }),
        prismaClient_1.prisma.sales.findMany({ where: { orderId } }),
    ]);
    return { shipmentIdByGroupKey, shipments, sales };
}
//# sourceMappingURL=order-shipment.service.js.map