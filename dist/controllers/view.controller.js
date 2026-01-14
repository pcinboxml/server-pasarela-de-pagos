"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.pendingMP = exports.failedMP = exports.successMP = exports.estatusPay = void 0;
const path_1 = __importDefault(require("path"));
const fs_1 = __importDefault(require("fs"));
const estatusPay = async (req, res) => {
    // const { idOrder, date, totalAmount } = req.query;
    try {
        const pathHtml = path_1.default.resolve(__dirname, "../../src/views/estatusPay.ejs");
        if (!fs_1.default.existsSync(pathHtml)) {
            throw new Error(`No se encontró la plantilla en: ${pathHtml}`);
        }
        return res.render(pathHtml);
    }
    catch (error) {
        return res.status(500).json({
            ok: false,
            message: "Error interno de servidor",
            error: error.message,
        });
    }
};
exports.estatusPay = estatusPay;
const successMP = async (req, res) => {
    try {
        const pathHtml = path_1.default.resolve(__dirname, "../../src/views/successMP.ejs");
        if (!fs_1.default.existsSync(pathHtml)) {
            throw new Error(`No se encontró la plantilla en: ${pathHtml}`);
        }
        return res.render(pathHtml);
    }
    catch (error) {
        return res.status(500).json({
            ok: false,
            message: "Error interno del servidor",
            error: error.message,
        });
    }
};
exports.successMP = successMP;
const failedMP = async (req, res) => {
    try {
        const pathHtml = path_1.default.resolve(__dirname, "../../src/views/failedMP.ejs");
        if (!fs_1.default.existsSync(pathHtml)) {
            throw new Error(`No se encontró la plantilla en: ${pathHtml}`);
        }
        return res.render(pathHtml);
    }
    catch (error) {
        return res.status(500).json({
            ok: false,
            message: "Error interno del servidor",
            error: error.message,
        });
    }
};
exports.failedMP = failedMP;
const pendingMP = async (req, res) => {
    try {
        const pathHtml = path_1.default.resolve(__dirname, "../../src/views/pendingMP.ejs");
        if (!fs_1.default.existsSync(pathHtml)) {
            throw new Error(`No se encontró la plantilla en: ${pathHtml}`);
        }
        return res.render(pathHtml);
    }
    catch (error) {
        return res.status(500).json({
            ok: false,
            message: "Error interno del servidor",
            error: error.message,
        });
    }
};
exports.pendingMP = pendingMP;
//# sourceMappingURL=view.controller.js.map