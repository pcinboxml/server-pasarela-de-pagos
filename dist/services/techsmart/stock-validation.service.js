"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.validateTechSmartStockForCheckoutItems = validateTechSmartStockForCheckoutItems;
exports.validateTechSmartStockForOrderSales = validateTechSmartStockForOrderSales;
const techsmart_constants_1 = require("../../constants/techsmart.constants");
const techsmart_client_1 = require("../../config/techsmart.client");
const prismaClient_1 = require("../../db/prismaClient");
const techsmart_service_1 = require("./techsmart.service");
async function validateTechSmartStockForCheckoutItems(items) {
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
            const existencia = await (0, techsmart_client_1.getExistenciaProducto)(idProductExt);
            const stock = Number(existencia.Existencia);
            const quantity = Number(item.quantity);
            if (!Number.isFinite(stock) || stock < quantity) {
                errors.push(`${existencia.Descripcion || idProductExt}: existencia ${stock}, solicitado ${quantity}`);
            }
        }
        catch (error) {
            const message = error instanceof techsmart_client_1.TechSmartWsError
                ? error.message
                : error instanceof Error
                    ? error.message
                    : "Error al consultar existencia";
            errors.push(`${idProductExt}: ${message}`);
        }
    }
    if (errors.length > 0) {
        throw new techsmart_service_1.TechSmartValidationError(`Stock TechSmart insuficiente o no disponible: ${errors.join("; ")}`);
    }
}
async function validateTechSmartStockForOrderSales(sales) {
    const techSmartSales = sales.filter((sale) => Number(sale.products.providerId) === techsmart_constants_1.TECHSMART_PROVIDER_ID);
    if (techSmartSales.length === 0) {
        return;
    }
    await validateTechSmartStockForCheckoutItems(techSmartSales.map((sale) => ({
        idProduct: Number(sale.products.idProduct),
        idProductExt: sale.products.idProductExt,
        quantity: Number(sale.quantity || 1),
        providerId: techsmart_constants_1.TECHSMART_PROVIDER_ID,
    })));
}
//# sourceMappingURL=stock-validation.service.js.map