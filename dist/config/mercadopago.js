"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.clientMp = exports.sdkMp = void 0;
const axios_1 = __importDefault(require("axios"));
require("../config/loadEnv");
const mercadopago_1 = require("mercadopago");
exports.sdkMp = new mercadopago_1.MercadoPagoConfig({
    accessToken: process.env.MP_ACCESS_TOKEN || "",
});
exports.clientMp = axios_1.default.create({
    baseURL: "https://api.mercadopago.com",
    headers: {
        Authorization: `Bearer ${process.env.MP_ACCESS_TOKEN || ""}`,
    },
});
//# sourceMappingURL=mercadopago.js.map