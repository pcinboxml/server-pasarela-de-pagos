"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.sendEmail = void 0;
exports.mapBrandToPaymentMethodId = mapBrandToPaymentMethodId;
exports.parseBigInts = parseBigInts;
const dotenv_1 = __importDefault(require("dotenv"));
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
//# sourceMappingURL=utils.js.map