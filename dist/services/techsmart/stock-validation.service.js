"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.validateTechSmartStockForCheckoutItems = validateTechSmartStockForCheckoutItems;
exports.validateTechSmartStockForOrderSales = validateTechSmartStockForOrderSales;
const techsmart_constants_1 = require("../../constants/techsmart.constants");
const techsmart_service_1 = require("./techsmart.service");
const techsmart_stock_util_1 = require("./techsmart-stock.util");
const techsmart_logger_util_1 = require("../../utils/techsmart-logger.util");
async function validateTechSmartStockForCheckoutItems(items, _context) {
    (0, techsmart_logger_util_1.logTechSmartService)("validateTechSmartStockForCheckoutItems", "in", {
        itemCount: items.length,
        items,
    });
    const techSmartItems = items.filter((item) => Number(item.providerId) === techsmart_constants_1.TECHSMART_PROVIDER_ID);
    if (techSmartItems.length === 0) {
        return;
    }
    const errors = [];
    for (const item of techSmartItems) {
        const quantity = Number(item.quantity) || 1;
        const label = item.idProductExt || item.idProduct;
        const dbStock = await (0, techsmart_stock_util_1.resolveTechSmartDbStock)(Number(item.idProduct), item.storeId);
        if (dbStock == null) {
            errors.push(`Producto ${item.idProduct} no encontrado`);
            continue;
        }
        if (dbStock < quantity) {
            errors.push(`${label}: existencia local ${dbStock}, solicitado ${quantity}`);
        }
    }
    if (errors.length > 0) {
        const message = `Stock TechSmart insuficiente o no disponible: ${errors.join("; ")}`;
        (0, techsmart_logger_util_1.logTechSmartService)("validateTechSmartStockForCheckoutItems", "error", {
            message,
            errors,
        });
        throw new techsmart_service_1.TechSmartValidationError(message);
    }
    (0, techsmart_logger_util_1.logTechSmartService)("validateTechSmartStockForCheckoutItems", "out", {
        ok: true,
        validated: techSmartItems.length,
    });
}
async function validateTechSmartStockForOrderSales(sales, context) {
    (0, techsmart_logger_util_1.logTechSmartService)("validateTechSmartStockForOrderSales", "in", {
        salesCount: sales.length,
    });
    const techSmartSales = sales.filter((sale) => Number(sale.products.providerId) === techsmart_constants_1.TECHSMART_PROVIDER_ID);
    if (techSmartSales.length === 0) {
        return;
    }
    await validateTechSmartStockForCheckoutItems(techSmartSales.map((sale) => ({
        idProduct: Number(sale.products.idProduct),
        idProductExt: sale.products.idProductExt,
        quantity: Number(sale.quantity || 1),
        providerId: techsmart_constants_1.TECHSMART_PROVIDER_ID,
    })), context);
    (0, techsmart_logger_util_1.logTechSmartService)("validateTechSmartStockForOrderSales", "out", { ok: true });
}
//# sourceMappingURL=stock-validation.service.js.map