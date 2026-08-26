"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.TECHSMART_PROVIDER_ID = exports.DICOTECH_PROVIDER_ID = exports.CheckoutStockValidationError = void 0;
exports.validateCheckoutStockForItems = validateCheckoutStockForItems;
exports.validateCheckoutStockForOrderSales = validateCheckoutStockForOrderSales;
exports.shouldBlockCheckoutOnStockError = shouldBlockCheckoutOnStockError;
exports.validateOrderStockBeforeWebhookFulfillment = validateOrderStockBeforeWebhookFulfillment;
const core_1 = require("@pcinbox/core");
Object.defineProperty(exports, "DICOTECH_PROVIDER_ID", { enumerable: true, get: function () { return core_1.DICOTECH_PROVIDER_ID; } });
Object.defineProperty(exports, "TECHSMART_PROVIDER_ID", { enumerable: true, get: function () { return core_1.TECHSMART_PROVIDER_ID; } });
const techsmart_constants_1 = require("../constants/techsmart.constants");
const techsmart_logger_util_1 = require("../utils/techsmart-logger.util");
const prismaClient_1 = require("../db/prismaClient");
const paymentValidation_1 = require("./paymentValidation");
const stock_validation_service_1 = require("./dicotech/stock-validation.service");
const dicotech_api_service_1 = require("./dicotech/dicotech-api.service");
const techsmart_client_1 = require("../config/techsmart.client");
const techsmart_stock_util_1 = require("./techsmart/techsmart-stock.util");
const techsmart_service_1 = require("./techsmart/techsmart.service");
class CheckoutStockValidationError extends Error {
    constructor(message) {
        super(message);
        this.name = "CheckoutStockValidationError";
    }
}
exports.CheckoutStockValidationError = CheckoutStockValidationError;
/** providerId e idProductExt desde BD — no confiar en el payload del cliente. */
async function resolveCheckoutStockItemsFromDb(items) {
    if (items.length === 0) {
        return items;
    }
    const productIds = [
        ...new Set(items
            .map((item) => Number(item.idProduct))
            .filter((id) => Number.isFinite(id))),
    ];
    const dbProducts = await prismaClient_1.prisma.products.findMany({
        where: { idProduct: { in: productIds }, active: 1 },
        select: { idProduct: true, providerId: true, idProductExt: true },
    });
    const productMap = new Map(dbProducts.map((product) => [Number(product.idProduct), product]));
    return items.map((item) => {
        const dbProduct = productMap.get(Number(item.idProduct));
        const idProductExt = item.idProductExt?.toString().trim() ||
            dbProduct?.idProductExt?.toString() ||
            null;
        return {
            ...item,
            providerId: dbProduct ? Number(dbProduct.providerId) : null,
            idProductExt,
        };
    });
}
async function validatePcinboxStockForCheckoutItems(items) {
    if (items.length === 0) {
        return;
    }
    const errors = [];
    for (const item of items) {
        const quantity = Number(item.quantity) || 1;
        const product = await prismaClient_1.prisma.products.findFirst({
            where: {
                idProduct: Number(item.idProduct),
                active: 1,
            },
            select: { stock: true, name: true },
        });
        if (!product) {
            errors.push(`Producto ${item.idProduct} no encontrado`);
            continue;
        }
        let available = Number(product.stock ?? 0);
        if (item.storeId != null && item.storeId !== "") {
            const branchStock = await prismaClient_1.prisma.product_stock.findFirst({
                where: {
                    productId: Number(item.idProduct),
                    branchId: Number(item.storeId),
                },
                select: { stock: true },
            });
            if (branchStock?.stock != null) {
                available = Number(branchStock.stock);
            }
        }
        if (!Number.isFinite(available) || available < quantity) {
            errors.push(`${product.name || item.idProduct}: existencia ${available}, solicitado ${quantity}`);
        }
    }
    if (errors.length > 0) {
        throw new CheckoutStockValidationError(`Stock PCInBOX insuficiente: ${errors.join("; ")}`);
    }
}
async function validateTechSmartBranchesForCheckoutItems(items) {
    (0, techsmart_logger_util_1.logTechSmartService)("validateTechSmartBranchesForCheckoutItems", "in", {
        items,
    });
    const techSmartItems = (0, core_1.filterItemsByProvider)(items, core_1.TECHSMART_PROVIDER_ID);
    if (techSmartItems.length === 0) {
        return;
    }
    const storeIds = [
        ...new Set(techSmartItems
            .map((item) => item.storeId != null && item.storeId !== ""
            ? Number(item.storeId)
            : null)
            .filter((id) => id != null && Number.isFinite(id))),
    ];
    if (storeIds.length === 0) {
        return;
    }
    const branches = await prismaClient_1.prisma.branches.findMany({
        where: { idBranche: { in: storeIds } },
        select: { idBranche: true, name: true },
    });
    const branchNameById = new Map(branches.map((branch) => [Number(branch.idBranche), branch.name]));
    for (const item of techSmartItems) {
        if (item.storeId == null || item.storeId === "") {
            continue;
        }
        const branchName = branchNameById.get(Number(item.storeId));
        if ((0, techsmart_constants_1.isTechSmartBranchDisabled)(branchName)) {
            throw new CheckoutStockValidationError("Hay una sucursal no disponible para compras.");
        }
    }
    (0, techsmart_logger_util_1.logTechSmartService)("validateTechSmartBranchesForCheckoutItems", "out", {
        ok: true,
        validated: techSmartItems.length,
    });
}
async function validateTechSmartLocalStockForCheckoutItems(items) {
    if (items.length === 0) {
        return;
    }
    const errors = [];
    for (const item of items) {
        const quantity = Number(item.quantity) || 1;
        const available = await (0, techsmart_stock_util_1.resolveTechSmartDbStock)(Number(item.idProduct), item.storeId);
        if (available == null) {
            errors.push(`Producto ${item.idProduct} no encontrado`);
            continue;
        }
        if (available < quantity) {
            errors.push(`${item.idProductExt || item.idProduct}: existencia local ${available}, solicitado ${quantity}`);
        }
    }
    if (errors.length > 0) {
        throw new CheckoutStockValidationError(`Stock TechSmart insuficiente: ${errors.join("; ")}`);
    }
}
async function validateStockByActiveProviders(resolvedItems, activeProviderIds, context) {
    for (const providerId of activeProviderIds) {
        if (!(0, core_1.isKnownProviderId)(providerId)) {
            continue;
        }
        const providerItems = (0, core_1.filterItemsByProvider)(resolvedItems, providerId);
        if (providerItems.length === 0) {
            continue;
        }
        if (providerId === core_1.PCINBOX_PROVIDER_ID) {
            await validatePcinboxStockForCheckoutItems(providerItems);
            continue;
        }
        if (providerId === core_1.TECHSMART_PROVIDER_ID) {
            await validateTechSmartBranchesForCheckoutItems(providerItems);
            await validateTechSmartLocalStockForCheckoutItems(providerItems);
            continue;
        }
        if (providerId === core_1.DICOTECH_PROVIDER_ID) {
            console.log(`[dicotech] Validando stock para ${providerItems.length} línea(s)`);
            await (0, stock_validation_service_1.validateDicotechStockForCheckoutItems)(providerItems);
        }
    }
}
async function validateCheckoutStockForItems(items, context) {
    const dataProduct = items.map((item) => ({
        idProduct: item.idProduct,
        quantity: item.quantity,
        storeId: item.storeId,
    }));
    const activeProviderIds = await (0, paymentValidation_1.getCheckoutProviderIdsFromProducts)(dataProduct);
    const resolvedItems = await resolveCheckoutStockItemsFromDb(items);
    try {
        await validateStockByActiveProviders(resolvedItems, activeProviderIds, context);
    }
    catch (error) {
        if (error instanceof techsmart_service_1.TechSmartValidationError ||
            error instanceof stock_validation_service_1.DicotechValidationError ||
            error instanceof CheckoutStockValidationError) {
            throw new CheckoutStockValidationError(error instanceof Error ? error.message : "Error de stock");
        }
        throw error;
    }
}
async function validateCheckoutStockForOrderSales(sales, context) {
    const items = sales.map((sale) => ({
        idProduct: Number(sale.products.idProduct),
        idProductExt: sale.products.idProductExt,
        quantity: Number(sale.quantity || 1),
        providerId: Number(sale.products.providerId),
        storeId: sale.shipments?.storeId ?? null,
    }));
    const dataProduct = items.map((item) => ({
        idProduct: item.idProduct,
        quantity: item.quantity,
        storeId: item.storeId,
    }));
    const activeProviderIds = await (0, paymentValidation_1.getCheckoutProviderIdsFromProducts)(dataProduct);
    const resolvedItems = await resolveCheckoutStockItemsFromDb(items);
    try {
        await validateStockByActiveProviders(resolvedItems, activeProviderIds, context);
    }
    catch (error) {
        if (error instanceof techsmart_service_1.TechSmartValidationError ||
            error instanceof stock_validation_service_1.DicotechValidationError ||
            error instanceof CheckoutStockValidationError) {
            throw new CheckoutStockValidationError(error instanceof Error ? error.message : "Error de stock");
        }
        throw error;
    }
}
function isExternalProviderUnavailableError(error) {
    return (error instanceof techsmart_client_1.TechSmartWsError ||
        error instanceof dicotech_api_service_1.DicotechApiError ||
        error instanceof stock_validation_service_1.DicotechValidationError ||
        error instanceof techsmart_service_1.TechSmartValidationError);
}
function isConfirmedLocalStockShortage(message) {
    const normalized = message.toLowerCase();
    return (normalized.includes("existencia local") ||
        (normalized.includes("existencia") && normalized.includes("solicitado")) ||
        (normalized.includes("(bd local)") && normalized.includes("solicitado")));
}
function shouldBlockCheckoutOnStockError(error) {
    if (!(error instanceof Error)) {
        return false;
    }
    if (error instanceof CheckoutStockValidationError) {
        return isConfirmedLocalStockShortage(error.message);
    }
    if (error instanceof techsmart_service_1.TechSmartValidationError ||
        error instanceof stock_validation_service_1.DicotechValidationError) {
        return isConfirmedLocalStockShortage(error.message);
    }
    return false;
}
/**
 * Valida stock antes de fulfillment en webhook.
 * Si el proveedor externo no responde, no bloquea el pago ni el registro en BD.
 */
async function validateOrderStockBeforeWebhookFulfillment(idOrder, sales) {
    try {
        await validateCheckoutStockForOrderSales(sales);
        return true;
    }
    catch (error) {
        const message = error instanceof Error ? error.message : "Error de validación de stock";
        if ((isExternalProviderUnavailableError(error) ||
            error instanceof CheckoutStockValidationError) &&
            !isConfirmedLocalStockShortage(message)) {
            console.warn(`[stock] Orden ${idOrder}: proveedor externo no disponible; se continúa fulfillment. ${message}`);
            return true;
        }
        console.error(`[stock] Orden ${idOrder}: stock insuficiente antes de fulfillment — ${message}`);
        return false;
    }
}
//# sourceMappingURL=checkout-stock-validation.service.js.map