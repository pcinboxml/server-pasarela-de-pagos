"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.shouldUseDicotechDbStockFallback = shouldUseDicotechDbStockFallback;
exports.resolveDicotechDbStock = resolveDicotechDbStock;
const dicotech_constants_1 = require("../../constants/dicotech.constants");
const prismaClient_1 = require("../../db/prismaClient");
const dicotech_api_service_1 = require("./dicotech-api.service");
const dicotech_logger_util_1 = require("../../utils/dicotech-logger.util");
const axios_1 = __importDefault(require("axios"));
function shouldUseDicotechDbStockFallback(error) {
    if (process.env.DICOTECH_STOCK_FALLBACK_DB === "false") {
        return false;
    }
    if (error instanceof dicotech_api_service_1.DicotechApiError) {
        return true;
    }
    if (axios_1.default.isAxiosError(error)) {
        return true;
    }
    return process.env.DICOTECH_STOCK_FALLBACK_DB === "true";
}
async function resolveDicotechDbStock(idProductExt, storeId) {
    (0, dicotech_logger_util_1.logDicotechService)("resolveDicotechDbStock", "in", {
        idProductExt,
        storeId,
    });
    const product = await prismaClient_1.prisma.products.findFirst({
        where: {
            idProductExt: String(idProductExt),
            providerId: dicotech_constants_1.DICOTECH_PROVIDER_ID,
            active: 1,
        },
        select: { idProduct: true, stock: true },
    });
    if (!product) {
        (0, dicotech_logger_util_1.logDicotechService)("resolveDicotechDbStock", "out", {
            idProductExt,
            storeId,
            stock: null,
        });
        return null;
    }
    let available = Number(product.stock ?? 0);
    if (storeId != null && storeId !== "") {
        const branchStock = await prismaClient_1.prisma.product_stock.findFirst({
            where: {
                productId: Number(product.idProduct),
                branchId: Number(storeId),
            },
            select: { stock: true },
        });
        if (branchStock?.stock != null) {
            available = Number(branchStock.stock);
        }
    }
    const result = Number.isFinite(available) ? available : null;
    (0, dicotech_logger_util_1.logDicotechService)("resolveDicotechDbStock", "out", {
        idProductExt,
        storeId,
        stock: result,
    });
    return result;
}
//# sourceMappingURL=dicotech-stock.util.js.map