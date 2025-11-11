"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const dotenv_1 = __importDefault(require("dotenv"));
const axios_1 = __importDefault(require("axios"));
dotenv_1.default.config({ path: ".env.prod" });
const ApiOpenPay = axios_1.default.create({
    baseURL: "https://sandbox-api.openpay.mx/v1",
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