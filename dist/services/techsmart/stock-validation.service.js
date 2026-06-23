"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.validateTechSmartStockForCheckoutItems = validateTechSmartStockForCheckoutItems;
exports.validateTechSmartStockForOrderSales = validateTechSmartStockForOrderSales;
const techsmart_constants_1 = require("../../constants/techsmart.constants");
const techsmart_client_1 = require("../../config/techsmart.client");
const prismaClient_1 = require("../../db/prismaClient");
const techsmart_service_1 = require("./techsmart.service");
const techsmart_existencia_service_1 = require("./techsmart-existencia.service");
const techsmart_stock_util_1 = require("./techsmart-stock.util");
const techsmart_logger_util_1 = require("../../utils/techsmart-logger.util");
async function validateTechSmartStockForCheckoutItems(items, context) {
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
        let idProductExt = item.idProductExt ? String(item.idProductExt) : null;
        if (!idProductExt) {
            const product = await prismaClient_1.prisma.products.findFirst({
                where: {
                    idProduct: Number(item.idProduct),
                    providerId: techsmart_constants_1.TECHSMART_PROVIDER_ID,
                    active: 1,
                },
                select: {
                    idProductExt: true,
                    name: true,
                },
            });
            if (!product?.idProductExt) {
                errors.push(`Producto ${item.idProduct} sin idProductExt configurado`);
                continue;
            }
            idProductExt = String(product.idProductExt);
        }
        try {
            const existencia = await (0, techsmart_existencia_service_1.fetchTechSmartExistencia)(idProductExt, {
                idProduct: Number(item.idProduct),
                storeId: item.storeId ?? null,
                ...(context?.authHeader ? { authHeader: context.authHeader } : {}),
            });
            const stock = Number(existencia.Existencia);
            const quantity = Number(item.quantity);
            if (!Number.isFinite(stock) || stock < quantity) {
                errors.push(`${existencia.Descripcion || idProductExt}: existencia ${stock}, solicitado ${quantity}`);
            }
        }
        catch (error) {
            const dbStock = await (0, techsmart_stock_util_1.resolveTechSmartDbStock)(Number(item.idProduct), item.storeId);
            if (dbStock != null) {
                const quantity = Number(item.quantity);
                if (dbStock < quantity) {
                    errors.push(`${idProductExt}: existencia local ${dbStock}, solicitado ${quantity}`);
                }
                else if ((0, techsmart_stock_util_1.shouldUseTechSmartDbStockFallback)(error)) {
                    console.warn(`[techsmart] WS no disponible; stock validado con BD (${dbStock}) para ${idProductExt}.`);
                }
                continue;
            }
            if ((0, techsmart_stock_util_1.shouldUseTechSmartDbStockFallback)(error)) {
                console.warn(`[techsmart] WS no disponible y sin stock en BD para ${idProductExt}; se permite continuar checkout.`);
                continue;
            }
            const message = error instanceof techsmart_client_1.TechSmartWsError
                ? error.message
                : error instanceof Error
                    ? error.message
                    : "Error al consultar existencia";
            errors.push(`${idProductExt}: ${message}`);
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