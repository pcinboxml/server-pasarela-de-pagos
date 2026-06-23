"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.DicotechValidationError = void 0;
exports.validateDicotechStockForCheckoutItems = validateDicotechStockForCheckoutItems;
exports.validateDicotechStockForOrderSales = validateDicotechStockForOrderSales;
const dicotech_constants_1 = require("../../constants/dicotech.constants");
const prismaClient_1 = require("../../db/prismaClient");
const branches_service_1 = require("../branches.service");
const dicotech_api_service_1 = require("./dicotech-api.service");
const dicotech_logger_util_1 = require("../../utils/dicotech-logger.util");
const dicotech_stock_util_1 = require("./dicotech-stock.util");
class DicotechValidationError extends Error {
    constructor(message) {
        super(message);
        this.name = "DicotechValidationError";
    }
}
exports.DicotechValidationError = DicotechValidationError;
function parseAvailableAtStore(stores, zegucomStoreId) {
    if (!stores || typeof stores !== "object") {
        return 0;
    }
    const raw = stores[String(zegucomStoreId)] ??
        stores[zegucomStoreId];
    const parsed = Number(raw);
    return Number.isFinite(parsed) ? parsed : 0;
}
async function fetchZegucomProducts(items) {
    const availability = new Map();
    const rows = await (0, dicotech_api_service_1.postDicotechGetProductBatched)(items);
    for (const { code, store, row } of rows) {
        const key = `${code}@${store}`;
        const entry = row;
        if (!entry?.result || !entry?.data) {
            availability.set(key, 0);
            continue;
        }
        const stores = entry.data.stores ?? entry.data.store ?? entry.data.Stores;
        availability.set(key, parseAvailableAtStore(stores, store));
    }
    return availability;
}
async function validateDicotechItemsWithDbFallback(requestItems, errors) {
    for (const item of requestItems) {
        const dbStock = await (0, dicotech_stock_util_1.resolveDicotechDbStock)(item.code, item.storeId);
        if (dbStock == null) {
            console.warn(`[dicotech] API no disponible y sin stock en BD para ${item.label}; se permite continuar checkout.`);
            continue;
        }
        if (dbStock < item.quantity) {
            errors.push(`${item.label} (BD local): existencia ${dbStock}, solicitado ${item.quantity}`);
            continue;
        }
        console.warn(`[dicotech] API no disponible; stock validado con BD (${dbStock}) para ${item.label}.`);
    }
}
async function validateDicotechStockForCheckoutItems(items) {
    const dicotechItems = items.filter((item) => Number(item.providerId) === dicotech_constants_1.DICOTECH_PROVIDER_ID);
    (0, dicotech_logger_util_1.logDicotechService)("validateDicotechStockForCheckoutItems", "in", {
        itemCount: dicotechItems.length,
        items: dicotechItems.map((item) => ({
            idProduct: item.idProduct,
            idProductExt: item.idProductExt,
            quantity: item.quantity,
            storeId: item.storeId,
        })),
    });
    if (dicotechItems.length === 0) {
        (0, dicotech_logger_util_1.logDicotechService)("validateDicotechStockForCheckoutItems", "out", {
            ok: true,
            skipped: true,
        });
        return;
    }
    const errors = [];
    const requestItems = [];
    for (const item of dicotechItems) {
        let code = item.idProductExt ? String(item.idProductExt).trim() : "";
        if (!code) {
            const product = await prismaClient_1.prisma.products.findFirst({
                where: {
                    idProduct: Number(item.idProduct),
                    providerId: dicotech_constants_1.DICOTECH_PROVIDER_ID,
                    active: 1,
                },
                select: { idProductExt: true, name: true },
            });
            if (!product?.idProductExt) {
                errors.push(`Producto ${item.idProduct} sin clave Dicotech (idProductExt)`);
                continue;
            }
            code = String(product.idProductExt);
        }
        const zegucomStore = await (0, branches_service_1.resolveDicotechZegucomStoreId)(item.storeId);
        if (zegucomStore == null) {
            errors.push(`${code}: no se pudo resolver almacén Zegucom para storeId ${item.storeId ?? "null"}`);
            continue;
        }
        requestItems.push({
            code,
            store: zegucomStore,
            quantity: Number(item.quantity) || 1,
            label: code,
            storeId: item.storeId ?? null,
        });
    }
    if (errors.length > 0) {
        throw new DicotechValidationError(`Stock Dicotech insuficiente o no disponible: ${errors.join("; ")}`);
    }
    try {
        const availability = await fetchZegucomProducts(requestItems.map((item) => ({ code: item.code, store: item.store })));
        for (const item of requestItems) {
            const key = `${item.code}@${item.store}`;
            const available = availability.get(key) ?? 0;
            if (available < item.quantity) {
                errors.push(`${item.label} (almacén ${item.store}): existencia ${available}, solicitado ${item.quantity}`);
            }
        }
    }
    catch (error) {
        if (error instanceof DicotechValidationError) {
            throw error;
        }
        if ((0, dicotech_stock_util_1.shouldUseDicotechDbStockFallback)(error)) {
            (0, dicotech_logger_util_1.logDicotechService)("validateDicotechStockForCheckoutItems", "out", {
                ok: true,
                fallback: "db",
                reason: error instanceof Error ? error.message : "API Dicotech no disponible",
            });
            await validateDicotechItemsWithDbFallback(requestItems, errors);
        }
        else {
            throw new DicotechValidationError((0, dicotech_api_service_1.formatDicotechHttpError)(error));
        }
    }
    if (errors.length > 0) {
        (0, dicotech_logger_util_1.logDicotechService)("validateDicotechStockForCheckoutItems", "error", {
            errors,
        });
        throw new DicotechValidationError(`Stock Dicotech insuficiente o no disponible: ${errors.join("; ")}`);
    }
    (0, dicotech_logger_util_1.logDicotechService)("validateDicotechStockForCheckoutItems", "out", {
        ok: true,
        validated: requestItems.length,
    });
}
async function validateDicotechStockForOrderSales(sales) {
    const dicotechSales = sales.filter((sale) => Number(sale.products.providerId) === dicotech_constants_1.DICOTECH_PROVIDER_ID);
    if (dicotechSales.length === 0) {
        return;
    }
    (0, dicotech_logger_util_1.logDicotechService)("validateDicotechStockForOrderSales", "in", {
        salesCount: dicotechSales.length,
    });
    await validateDicotechStockForCheckoutItems(dicotechSales.map((sale) => ({
        idProduct: Number(sale.products.idProduct),
        idProductExt: sale.products.idProductExt,
        quantity: Number(sale.quantity || 1),
        providerId: dicotech_constants_1.DICOTECH_PROVIDER_ID,
        storeId: sale.shipments?.storeId ?? null,
    })));
    (0, dicotech_logger_util_1.logDicotechService)("validateDicotechStockForOrderSales", "out", { ok: true });
}
//# sourceMappingURL=stock-validation.service.js.map