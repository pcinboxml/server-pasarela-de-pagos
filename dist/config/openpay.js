"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
require("../config/loadEnv");
const axios_1 = __importDefault(require("axios"));
const ApiOpenPay = axios_1.default.create({
    baseURL: process.env.BASE_URL_OPENPAY || "",
    timeout: 25000,
    auth: {
        username: process.env.PRIVATE_KEY_OPENPAY || "",
        password: "", // obligatorio dejarlo vacío
    },
    headers: {
        "Content-Type": "application/json",
    },
});
exports.default = ApiOpenPay;
//# sourceMappingURL=openpay.js.map