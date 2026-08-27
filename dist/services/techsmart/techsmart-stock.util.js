"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.shouldUseTechSmartDbStockFallback = shouldUseTechSmartDbStockFallback;
exports.resolveTechSmartDbStock = resolveTechSmartDbStock;
exports.partitionTechSmartItemsByWebService = partitionTechSmartItemsByWebService;
const techsmart_constants_1 = require("../../constants/techsmart.constants");
const techsmart_logger_util_1 = require("../../utils/techsmart-logger.util");
const prismaClient_1 = require("../../db/prismaClient");
const techsmart_client_1 = require("../../config/techsmart.client");
function shouldUseTechSmartDbStockFallback(error) {
    if (process.env.TECHSMART_STOCK_FALLBACK_DB === "false") {
        return false;
    }
    if (error instanceof techsmart_client_1.TechSmartWsError) {
        return true;
    }
    return process.env.TECHSMART_STOCK_FALLBACK_DB === "true";
}
async function resolveTechSmartDbStock(idProduct, storeId) {
    (0, techsmart_logger_util_1.logTechSmartService)("resolveTechSmartDbStock", "in", { idProduct, storeId });
    const product = await prismaClient_1.prisma.products.findFirst({
        where: {
            idProduct: Number(idProduct),
            providerId: techsmart_constants_1.TECHSMART_PROVIDER_ID,
            active: 1,
        },
        select: { stock: true },
    });
    if (!product) {
        return null;
    }
    let available = Number(product.stock ?? 0);
    if (storeId != null && storeId !== "") {
        const branchStock = await prismaClient_1.prisma.product_stock.findFirst({
            where: {
                productId: Number(idProduct),
                branchId: Number(storeId),
            },
            select: { stock: true },
        });
        if (branchStock?.stock != null) {
            available = Number(branchStock.stock);
        }
    }
    const result = Number.isFinite(available) ? available : null;
    (0, techsmart_logger_util_1.logTechSmartService)("resolveTechSmartDbStock", "out", {
        idProduct,
        storeId,
        stock: result,
    });
    return result;
}
async function partitionTechSmartItemsByWebService(items) {
    if (techsmart_constants_1.TECHSMART_WEB_SERVICE_BRANCH_NAMES.length === 0) {
        return { wsItems: [], localItems: items };
    }
    const storeIds = [
        ...new Set(items
            .map((item) => item.storeId != null && item.storeId !== ""
            ? Number(item.storeId)
            : null)
            .filter((id) => id != null && Number.isFinite(id))),
    ];
    const branches = storeIds.length > 0
        ? await prismaClient_1.prisma.branches.findMany({
            where: { idBranche: { in: storeIds } },
            select: { idBranche: true, name: true },
        })
        : [];
    const localStoreIds = new Set(branches
        .filter((branch) => !(0, techsmart_constants_1.usesTechSmartWebService)(branch.name))
        .map((branch) => Number(branch.idBranche)));
    const wsItems = [];
    const localItems = [];
    for (const item of items) {
        const storeId = item.storeId != null && item.storeId !== ""
            ? Number(item.storeId)
            : null;
        if (storeId != null && localStoreIds.has(storeId)) {
            localItems.push(item);
        }
        else {
            wsItems.push(item);
        }
    }
    return { wsItems, localItems };
}
//# sourceMappingURL=techsmart-stock.util.js.map