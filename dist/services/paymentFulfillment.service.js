"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.loadOrderSalesWithShipments = loadOrderSalesWithShipments;
exports.linkSalesToShipments = linkSalesToShipments;
exports.syncShipmentStoreIdsForOrder = syncShipmentStoreIdsForOrder;
exports.decrementProductStockForSales = decrementProductStockForSales;
exports.decrementBranchStockForSales = decrementBranchStockForSales;
exports.clearCartItemsForOrder = clearCartItemsForOrder;
const utils_1 = require("./utils");
async function loadOrderSalesWithShipments(tx, orderId) {
    return tx.sales.findMany({
        where: { orderId },
        orderBy: { idSale: "asc" },
        include: { shipments: true },
    });
}
async function linkSalesToShipments(tx, orderId) {
    const sales = await tx.sales.findMany({
        where: { orderId },
        orderBy: { idSale: "asc" },
    });
    const shipments = await tx.shipments.findMany({
        where: { orderId },
        orderBy: { idShipment: "asc" },
    });
    if (sales.length === 0 || shipments.length === 0)
        return;
    // Un shipment por bloque: si solo hay uno, todas las sales apuntan a él.
    if (shipments.length === 1) {
        const shipmentId = Number(shipments[0].idShipment);
        for (const sale of sales) {
            if (sale.shipmentId)
                continue;
            await tx.sales.update({
                where: { idSale: Number(sale.idSale) },
                data: { shipmentId },
            });
        }
        return;
    }
    for (let index = 0; index < sales.length; index++) {
        const sale = sales[index];
        const shipment = shipments[index];
        if (!sale || !shipment || sale.shipmentId)
            continue;
        await tx.sales.update({
            where: { idSale: Number(sale.idSale) },
            data: { shipmentId: Number(shipment.idShipment) },
        });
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
    for (let index = 0; index < salesOrdered.length; index++) {
        const sale = salesOrdered[index];
        if (!sale)
            continue;
        const productId = Number(sale.productId);
        const linkedShipment = sale.shipments ??
            (sale.shipmentId
                ? shipments.find((sh) => Number(sh.idShipment) === Number(sale.shipmentId))
                : shipments[index]);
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