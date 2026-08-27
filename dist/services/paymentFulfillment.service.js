"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.loadOrderSalesWithShipments = loadOrderSalesWithShipments;
exports.linkSalesToShipments = linkSalesToShipments;
exports.syncShipmentStoreIdsForOrder = syncShipmentStoreIdsForOrder;
exports.decrementProductStockForSales = decrementProductStockForSales;
exports.decrementBranchStockForSales = decrementBranchStockForSales;
exports.clearCartItemsForOrder = clearCartItemsForOrder;
const utils_1 = require("./utils");
const order_shipment_service_1 = require("./order-shipment.service");
const deliveryGroupKey_1 = require("../utils/deliveryGroupKey");
async function loadOrderSalesWithShipments(tx, orderId) {
    return tx.sales.findMany({
        where: { orderId },
        orderBy: { idSale: "asc" },
        include: { shipments: true },
    });
}
async function linkSalesToShipments(tx, orderId) {
    const sales = await tx.sales.findMany({
        where: { orderId, shipmentId: null },
        orderBy: { idSale: "asc" },
        include: {
            products: { select: { providerId: true, licenseType: true } },
        },
    });
    if (sales.length === 0)
        return;
    const shipments = await tx.shipments.findMany({
        where: { orderId },
        orderBy: { idShipment: "asc" },
    });
    if (shipments.length === 0)
        return;
    if (shipments.length === 1) {
        const shipmentId = Number(shipments[0].idShipment);
        for (const sale of sales) {
            await tx.sales.update({
                where: { idSale: Number(sale.idSale) },
                data: { shipmentId },
            });
        }
        return;
    }
    const shipmentByGroupKey = new Map();
    for (const shipment of shipments) {
        const groupKey = String(shipment.groupKey ?? "").trim();
        if (groupKey) {
            shipmentByGroupKey.set(groupKey, Number(shipment.idShipment));
        }
    }
    if (shipmentByGroupKey.size === 0) {
        return;
    }
    const userId = sales[0]?.userId;
    const cart = userId
        ? await tx.carts.findFirst({ where: { userId: BigInt(userId) } })
        : null;
    const cartItems = cart
        ? await (tx.cart_items || tx.cartItems).findMany({
            where: {
                carId: cart.idCart,
                productId: { in: sales.map((sale) => Number(sale.productId)) },
            },
        })
        : [];
    for (const sale of sales) {
        const productId = Number(sale.productId);
        const cartItem = cartItems.find((item) => Number(item.productId) === productId);
        const storeId = cartItem?.storeId ?? null;
        const providerId = sale.products?.providerId;
        const licenseType = sale.products?.licenseType ?? null;
        const digitalKey = [...shipmentByGroupKey.keys()].find((key) => key.endsWith(`::product:${productId}`));
        if (digitalKey) {
            await tx.sales.update({
                where: { idSale: Number(sale.idSale) },
                data: { shipmentId: shipmentByGroupKey.get(digitalKey) },
            });
            continue;
        }
        const matchingShipment = shipments.find((shipment) => {
            const groupKey = String(shipment.groupKey ?? "").trim();
            if (!groupKey || groupKey.includes("::product:"))
                return false;
            const { baseGroupKey } = (0, order_shipment_service_1.parseShipmentGroupingKey)(groupKey);
            const expectedKey = (0, deliveryGroupKey_1.buildDeliveryGroupKey)({
                storeId,
                providerId,
                licenseType,
            });
            return baseGroupKey === expectedKey;
        });
        if (matchingShipment) {
            await tx.sales.update({
                where: { idSale: Number(sale.idSale) },
                data: { shipmentId: Number(matchingShipment.idShipment) },
            });
        }
    }
}
async function syncShipmentStoreIdsForOrder(tx, orderId, userId, sales) {
    const storeIdByProduct = new Map();
    const slcCart = await tx.carts.findFirst({
        where: { userId: BigInt(userId) },
    });
    const cartItems = slcCart
        ? await (tx?.cart_items || tx.cartItems).findMany({
            where: {
                carId: slcCart.idCart,
                productId: { in: sales.map((s) => Number(s.productId)) },
            },
        })
        : [];
    const shipments = await tx.shipments.findMany({
        where: { orderId },
        orderBy: { idShipment: "asc" },
    });
    const salesOrdered = [...sales].sort((a, b) => Number(a.idSale) - Number(b.idSale));
    for (const sale of salesOrdered) {
        if (!sale)
            continue;
        const productId = Number(sale.productId);
        const linkedShipment = sale.shipments ??
            (sale.shipmentId
                ? shipments.find((sh) => Number(sh.idShipment) === Number(sale.shipmentId))
                : null);
        const existingStoreId = (0, utils_1.normalizeStoreId)(linkedShipment?.storeId);
        const matchingCartItem = cartItems.find((ci) => {
            if (Number(ci.productId) !== productId)
                return false;
            if (existingStoreId != null && ci.storeId != null) {
                return Number(ci.storeId) === existingStoreId;
            }
            return true;
        });
        const cartStoreId = (0, utils_1.normalizeStoreId)(matchingCartItem?.storeId);
        const resolvedStoreId = existingStoreId ?? cartStoreId;
        storeIdByProduct.set(productId, resolvedStoreId);
        const shipmentId = linkedShipment?.idShipment
            ? Number(linkedShipment.idShipment)
            : null;
        if (shipmentId == null || resolvedStoreId == null)
            continue;
        await tx.shipments.update({
            where: { idShipment: shipmentId },
            data: { storeId: resolvedStoreId },
        });
    }
    return storeIdByProduct;
}
async function decrementProductStockForSales(tx, sales) {
    const updates = [];
    for (const sale of sales) {
        const productId = Number(sale.productId);
        const quantity = Number(sale.quantity) || 0;
        if (quantity <= 0)
            continue;
        const updated = await tx.products.updateMany({
            where: {
                idProduct: productId,
                stock: { gte: quantity },
            },
            data: { stock: { decrement: quantity } },
        });
        if (updated.count === 0) {
            throw new Error(`Stock global insuficiente para producto ${productId} (cantidad ${quantity})`);
        }
        updates.push({ idProduct: productId, stock: quantity });
    }
    return updates;
}
async function decrementBranchStockForSales(tx, sales, storeIdByProduct) {
    for (const sale of sales) {
        const productId = Number(sale.productId);
        const quantity = Number(sale.quantity) || 0;
        if (quantity <= 0)
            continue;
        const storeId = (0, utils_1.normalizeStoreId)(sale.shipments?.storeId) ??
            storeIdByProduct?.get(productId) ??
            null;
        if (storeId == null)
            continue;
        const branchStock = await tx.product_stock.findFirst({
            where: {
                productId,
                branchId: Number(storeId),
            },
        });
        if (!branchStock)
            continue;
        const updated = await tx.product_stock.updateMany({
            where: {
                productId,
                branchId: Number(storeId),
                stock: { gte: quantity },
            },
            data: { stock: { decrement: quantity } },
        });
        if (updated.count === 0) {
            console.warn(`[webhook] Stock insuficiente en sucursal ${storeId} para producto ${productId}; se continúa.`);
        }
    }
}
async function clearCartItemsForOrder(tx, userId, sales) {
    const slcCart = await tx.carts.findFirst({
        where: { userId: BigInt(userId) },
    });
    if (!slcCart)
        return;
    const productIds = sales?.length
        ? [...new Set(sales.map((sale) => Number(sale.productId)))]
        : [];
    if (productIds.length === 0)
        return;
    await (tx.cart_items || tx.cartItems).updateMany({
        where: {
            carId: slcCart.idCart,
            active: 1,
            productId: { in: productIds },
        },
        data: { active: 0, quantity: 0 },
    });
}
//# sourceMappingURL=paymentFulfillment.service.js.map