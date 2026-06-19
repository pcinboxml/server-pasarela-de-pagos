"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.BRANCHES_DICO = exports.clientDico = void 0;
const axios_1 = __importDefault(require("axios"));
const dotenv_1 = __importDefault(require("dotenv"));
dotenv_1.default.config({ path: ".env.prod" });
exports.clientDico = axios_1.default.create({
    baseURL: process.env?.BASE_URL_API_DICOTECH || "",
    headers: {
        "Content-Type": "application/json",
    },
});
exports.clientDico.interceptors.request.use((config) => {
    if (config.data) {
        config.data = {
            headers: {
                auth: {
                    user_key: Number(process.env.CLAVE_DICOTECH),
                    password: process.env.PASSWORD_DICOTECH,
                },
            },
            request: config.data,
        };
    }
    return config;
});
exports.BRANCHES_DICO = [
    // { id: 4, name: "Arboledas" },
    { id: 1, name: "dicotech" },
    { id: 3, name: "Zacatecas" },
    { id: 16, name: "gdl" },
    // { id: 26, name: "dicoags2" },
    { id: 7, name: "leon" },
    { id: 22, name: "talentland" },
    { id: 35, name: "pn" },
    process.env.NODE_ENV !== "local" ? { id: 34, name: "santafe" } : { id: 26, name: "dicoags2" },
    process.env.NODE_ENV !== "local" ? { id: 30, name: "leon2" } : { id: 4, name: "Arboledas" },
];
//# sourceMappingURL=dicotech.js.map