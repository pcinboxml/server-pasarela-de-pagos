"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.clientMp = exports.sdkMp = void 0;
const axios_1 = __importDefault(require("axios"));
const dotenv_1 = __importDefault(require("dotenv"));
const mercadopago_1 = require("mercadopago");
const mercadopago_helpers_1 = require("../utils/mercadopago.helpers");
const envFile = process.env.NODE_ENV === "local" ? ".env.local" : ".env.prod";
dotenv_1.default.config({ path: envFile });
const accessToken = (0, mercadopago_helpers_1.getMercadoPagoAccessToken)();
exports.sdkMp = new mercadopago_1.MercadoPagoConfig({
    accessToken,
});
exports.clientMp = axios_1.default.create({
    baseURL: "https://api.mercadopago.com",
    headers: {
        Authorization: `Bearer ${accessToken}`,
    },
});
//# sourceMappingURL=mercadopago.js.map