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
const dotenv_1 = __importDefault(require("dotenv"));
const uuid_1 = require("uuid");
const mail_1 = __importDefault(require("@sendgrid/mail"));
mail_1.default.setApiKey(process.env.KEY_SENDGRID || "");
dotenv_1.default.config({ path: ".env.prod" });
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
// Función que genera un número de guía a partir de UUID
function generateNumberFromUUID(length = 10) {
    const uuid = (0, uuid_1.v4)(); // ej: '3b12f1df-5232-4c75-b2e1-5f3a1c4d3f87'
    const numbersOnly = uuid.replace(/\D/g, ""); // elimina letras
    return numbersOnly.slice(0, length); // recortamos a la longitud deseada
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
//# sourceMappingURL=utils.js.map