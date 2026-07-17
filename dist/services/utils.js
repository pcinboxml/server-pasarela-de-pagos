"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.normalizeStoreId = exports.sendEmail = void 0;
exports.mapBrandToPaymentMethodId = mapBrandToPaymentMethodId;
exports.parseBigInts = parseBigInts;
exports.calcularVolumen = calcularVolumen;
exports.generateNumberFromUUID = generateNumberFromUUID;
exports.generateUniqueTrackingNumber = generateUniqueTrackingNumber;
exports.resolveShipmentStoreId = resolveShipmentStoreId;
exports.syncShipmentStoreIdsFromCart = syncShipmentStoreIdsFromCart;
exports.decrementBranchStockForSales = decrementBranchStockForSales;
require("../config/loadEnv");
const uuid_1 = require("uuid");
const mail_1 = __importDefault(require("@sendgrid/mail"));
mail_1.default.setApiKey(process.env.KEY_SENDGRID || "");
function mapBrandToPaymentMethodId(brand) {
    const map = {
        visa: "visa",
        mastercard: "master",
        master: "master",
        amex: "amex",
        naranja: "naranja",
        cabal: "cabal",
        // Puedes agregar más según tu base de datos
    };
    const key = brand.trim().toLowerCase();
    return map[key] || null;
}
function parseBigInts(obj) {
    return JSON.parse(JSON.stringify(obj, (key, value) => typeof value === "bigint" ? Number(value) : value));
}
const sendEmail = async (subject, text) => {
    const msg = {
        from: process.env.FROM_EMAIL || "",
        to: process.env.FROM_EMAIL || "",
        subject: subject,
        text: text,
    };
    try {
        const resMail = await mail_1.default.send(msg);
        return resMail;
    }
    catch (error) {
        throw error;
    }
};
exports.sendEmail = sendEmail;
function calcularVolumen(product) {
    return product.width * product.height * product.length;
}
// Función que genera un número de guía a partir de UUID garantizando la longitud
function generateNumberFromUUID(length = 10) {
    let numbersOnly = "";
    while (numbersOnly.length < length) {
        numbersOnly += (0, uuid_1.v4)().replace(/\D/g, "");
    }
    return numbersOnly.slice(0, length);
}
async function generateUniqueTrackingNumber(prismaClient, length = 10) {
    for (let attempt = 0; attempt < 50; attempt++) {
        const candidate = generateNumberFromUUID(length);
        const existing = await prismaClient.shipments.findFirst({
            where: { trackingNumber: candidate },
        });
        if (!existing) {
            return candidate;
        }
    }
    throw new Error("No se pudo generar un número de guía único");
}
const normalizeStoreId = (storeId) => {
    if (storeId === null || storeId === "null" || storeId === undefined) {
        return null;
    }
    const n = Number(storeId);
    return isNaN(n) ? null : n;
};
exports.normalizeStoreId = normalizeStoreId;
function resolveShipmentStoreId(item, newDataPurchase) {
    const findStoreId = newDataPurchase?.find((ndp) => (0, exports.normalizeStoreId)(ndp?.storeId) === (0, exports.normalizeStoreId)(item?.storeId));
    return (0, exports.normalizeStoreId)(findStoreId?.storeId ?? item?.storeId);
}
async function syncShipmentStoreIdsFromCart(tx, userId, sales) {
    const storeIdByProduct = new Map();
    const slcCart = await tx.carts.findFirst({
        where: { userId: BigInt(userId) },
    });
    if (!slcCart)
        return storeIdByProduct;
    const cartItems = await (tx.cart_items || tx.cartItems).findMany({
        where: {
            carId: slcCart.idCart,
            productId: { in: sales.map((s) => Number(s.productId)) },
        },
    });
    for (const sale of sales) {
        const productId = Number(sale.productId);
        const cartStoreId = (0, exports.normalizeStoreId)(cartItems.find((ci) => Number(ci.productId) === productId)?.storeId);
        storeIdByProduct.set(productId, cartStoreId);
        if (cartStoreId == null)
            continue;
        const shipmentId = sale.shipmentId
            ? Number(sale.shipmentId)
            : sale.shipments?.idShipment
                ? Number(sale.shipments.idShipment)
                : null;
        if (!shipmentId)
            continue;
        await tx.shipments.updateMany({
            where: { idShipment: shipmentId, storeId: null },
            data: { storeId: cartStoreId },
        });
    }
    return storeIdByProduct;
}
async function decrementBranchStockForSales(tx, sales, storeIdByProduct) {
    for (const sale of sales) {
        const storeId = sale.shipments?.storeId ??
            storeIdByProduct?.get(Number(sale.productId)) ??
            null;
        if (storeId == null)
            continue;
        await tx.product_stock.updateMany({
            where: {
                productId: Number(sale.productId),
                branchId: Number(storeId),
                stock: { gte: Number(sale.quantity) },
            },
            data: { stock: { decrement: Number(sale.quantity) } },
        });
    }
}
//# sourceMappingURL=utils.js.map