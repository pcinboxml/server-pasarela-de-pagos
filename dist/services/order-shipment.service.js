"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.resolveShipmentGroupingKey = resolveShipmentGroupingKey;
exports.parseShipmentGroupingKey = parseShipmentGroupingKey;
exports.buildCheckoutGroupKey = buildCheckoutGroupKey;
exports.parsePurchaseGroupEntries = parsePurchaseGroupEntries;
exports.findPurchaseEntryForProduct = findPurchaseEntryForProduct;
exports.resolveShipmentCostsFromPurchaseData = resolveShipmentCostsFromPurchaseData;
exports.loadCheckoutProductMap = loadCheckoutProductMap;
exports.buildShipmentCreateRowsForProductLines = buildShipmentCreateRowsForProductLines;
exports.listCheckoutGroupKeysInOrder = listCheckoutGroupKeysInOrder;
exports.createOrderSalesAndShipments = createOrderSalesAndShipments;
exports.persistCheckoutSalesAndShipments = persistCheckoutSalesAndShipments;
const client_1 = require("@prisma/client");
const prismaClient_1 = require("../db/prismaClient");
const deliveryGroupKey_1 = require("../utils/deliveryGroupKey");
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
function resolveShipmentGroupingKey(params) {
    const groupKey = buildCheckoutGroupKey(params.storeId, params.providerId, params.licenseType);
    const isDigital = String(params.shippingMethod ?? "").toLowerCase() === "digital" ||
        (0, deliveryGroupKey_1.isDigitalLicenseType)(params.licenseType);
    if (isDigital) {
        return `${groupKey}::product:${params.idProduct}`;
    }
    return groupKey;
}
function parseShipmentGroupingKey(key) {
    const marker = "::product:";
    const markerIndex = key.indexOf(marker);
    if (markerIndex < 0) {
        return { baseGroupKey: key };
    }
    return {
        baseGroupKey: key.slice(0, markerIndex),
        idProduct: Number(key.slice(markerIndex + marker.length)),
    };
}
function buildCheckoutGroupKey(storeId, providerId, licenseType) {
    return (0, deliveryGroupKey_1.buildDeliveryGroupKey)({ storeId, providerId, licenseType });
}
function parsePurchaseGroupEntries(dataPurchase) {
    return Object.entries(dataPurchase).map(([groupKey, objData]) => {
        const parsed = (0, deliveryGroupKey_1.parseDeliveryGroupKey)(groupKey);
        return {
            groupKey,
            storeId: parsed.storeId,
            provider: parsed.providerId,
            data: (objData ?? {}),
        };
    });
}
function findPurchaseEntryForProduct(purchaseGroups, item) {
    const targetKey = buildCheckoutGroupKey(item.storeId, item.providerId, item.licenseType);
    return purchaseGroups.find((entry) => entry.groupKey === targetKey);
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
async function loadCheckoutProductMap(productIds) {
    const uniqueIds = [...new Set(productIds.map(Number).filter(Boolean))];
    if (!uniqueIds.length)
        return new Map();
    const rows = await prismaClient_1.prisma.products.findMany({
        where: { idProduct: { in: uniqueIds.map((id) => BigInt(id)) } },
        select: {
            idProduct: true,
            price: true,
            providerId: true,
            licenseType: true,
        },
    });
    return new Map(rows.map((row) => [
        Number(row.idProduct),
        {
            price: row.price,
            providerId: row.providerId,
            licenseType: row.licenseType,
        },
    ]));
}
function resolveShipmentGroupingKeyForLine(item, dbProd, purchaseGroups) {
    const purchaseEntry = findPurchaseEntryForProduct(purchaseGroups, {
        storeId: item.storeId,
        providerId: dbProd.providerId,
        licenseType: dbProd.licenseType ?? item.licenseType,
    });
    return resolveShipmentGroupingKey({
        idProduct: Number(item.idProduct),
        storeId: item.storeId,
        providerId: dbProd.providerId,
        licenseType: dbProd.licenseType ?? item.licenseType,
        shippingMethod: purchaseEntry?.data?.shipping_method,
    });
}
function findRepresentativeLineForShipmentKey(shipmentKey, dataProduct, productMap, purchaseGroups) {
    return dataProduct.find((item) => {
        const dbProd = productMap.get(Number(item.idProduct));
        if (!dbProd)
            return false;
        return (resolveShipmentGroupingKeyForLine(item, dbProd, purchaseGroups) ===
            shipmentKey);
    });
}
function buildShipmentCreateRowsForProductLines(params) {
    const seenGroups = new Set();
    const { orderId, products, purchaseGroups, resolveStoreId } = params;
    const rows = [];
    for (const item of products) {
        const purchaseEntry = findPurchaseEntryForProduct(purchaseGroups, item);
        const groupingKey = resolveShipmentGroupingKey({
            idProduct: Number(item.idProduct ?? 0),
            storeId: item.storeId,
            providerId: item.providerId,
            licenseType: item.licenseType,
            shippingMethod: purchaseEntry?.data?.shipping_method,
        });
        if (seenGroups.has(groupingKey))
            continue;
        seenGroups.add(groupingKey);
        const costs = resolveShipmentCostsFromPurchaseData(purchaseEntry?.data);
        rows.push({
            orderId: Number(orderId),
            groupKey: groupingKey,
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
function listCheckoutGroupKeysInOrder(products) {
    const keys = [];
    const seen = new Set();
    for (const item of products) {
        const key = buildCheckoutGroupKey(item.storeId, item.providerId, item.licenseType);
        if (seen.has(key))
            continue;
        seen.add(key);
        keys.push(key);
    }
    return keys;
}
async function createOrderSalesAndShipments(params) {
    const { orderId, userId, dataProduct, productMap, purchaseGroups, resolveStoreId, } = params;
    const groupKeysInOrder = [];
    const seenGroupKeys = new Set();
    for (const item of dataProduct) {
        const dbProd = productMap.get(Number(item.idProduct));
        if (!dbProd) {
            throw new Error(`Producto ${item.idProduct} no encontrado al crear ventas/envíos`);
        }
        const shipmentKey = resolveShipmentGroupingKeyForLine(item, dbProd, purchaseGroups);
        if (!seenGroupKeys.has(shipmentKey)) {
            seenGroupKeys.add(shipmentKey);
            groupKeysInOrder.push(shipmentKey);
        }
    }
    const shipmentIdByGroupKey = new Map();
    await prismaClient_1.prisma.$transaction(async (tx) => {
        for (const shipmentKey of groupKeysInOrder) {
            const { baseGroupKey } = parseShipmentGroupingKey(shipmentKey);
            const purchase = purchaseGroups.find((entry) => entry.groupKey === baseGroupKey);
            const costs = resolveShipmentCostsFromPurchaseData(purchase?.data);
            const parsed = (0, deliveryGroupKey_1.parseDeliveryGroupKey)(baseGroupKey);
            const representative = findRepresentativeLineForShipmentKey(shipmentKey, dataProduct, productMap, purchaseGroups);
            const representativeDbProd = representative
                ? productMap.get(Number(representative.idProduct))
                : null;
            const resolvedStoreId = resolveStoreId && representative && representativeDbProd
                ? resolveStoreId({
                    idProduct: Number(representative.idProduct),
                    storeId: representative.storeId,
                    providerId: representativeDbProd.providerId,
                    licenseType: representativeDbProd.licenseType ?? representative.licenseType,
                })
                : (0, utils_1.normalizeStoreId)(parsed.storeId === "null" ? null : parsed.storeId);
            const shipment = await tx.shipments.create({
                data: {
                    orderId,
                    groupKey: shipmentKey,
                    addressId: resolveShipmentAddressId(purchase?.data?.idAddress),
                    status: "procesando",
                    storeId: resolvedStoreId,
                    shipping_method: resolveShippingMethod(purchase?.data?.shipping_method),
                    createdAt: new Date(),
                    requireInsurance: costs.requireInsurance,
                    shippingCost: costs.shippingCost,
                    insuranceCost: costs.insuranceCost,
                },
            });
            shipmentIdByGroupKey.set(shipmentKey, Number(shipment.idShipment));
        }
        await tx.sales.createMany({
            data: dataProduct.map((item) => {
                const dbProd = productMap.get(Number(item.idProduct));
                const shipmentKey = resolveShipmentGroupingKeyForLine(item, dbProd, purchaseGroups);
                const unitPrice = Number(item.price ?? dbProd.price);
                return {
                    productId: Number(item.idProduct),
                    orderId,
                    userId,
                    quantity: Number(item.quantity),
                    total: unitPrice * Number(item.quantity),
                    status: "pending",
                    shipmentId: shipmentIdByGroupKey.get(shipmentKey) ?? null,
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
async function persistCheckoutSalesAndShipments(params) {
    const productMap = await loadCheckoutProductMap(params.trustedProducts.map((item) => Number(item.idProduct)));
    return createOrderSalesAndShipments({
        orderId: params.orderId,
        userId: params.userId,
        dataProduct: params.trustedProducts.map((item) => ({
            idProduct: Number(item.idProduct),
            quantity: Number(item.quantity),
            price: Number(item.price),
            storeId: item.storeId,
            licenseType: item.licenseType,
        })),
        productMap,
        purchaseGroups: params.purchaseGroups,
        resolveStoreId: params.resolveStoreId,
    });
}
//# sourceMappingURL=order-shipment.service.js.map