"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.successPayMP = void 0;
const path_1 = __importDefault(require("path"));
const fs_1 = __importDefault(require("fs"));
const successPayMP = async (req, res) => {
    const { idOrder, date, totalAmount } = req.query;
    try {
        const pathHtml = path_1.default.resolve(__dirname, "../../src/views/successMP.ejs");
        if (!fs_1.default.existsSync(pathHtml)) {
            throw new Error(`No se encontró la plantilla en: ${pathHtml}`);
        }
        return res.render(pathHtml, {
            orden: idOrder,
            date: date,
            methodPay: "Mercado Pago",
            totalAmount: totalAmount,
            linkApp: `https://pcinbox-client.vercel.app/pay-end?idOrder=${idOrder}&method_pay=mercadopago`,
        });
    }
    catch (error) {
        return res.status(500).json({
            ok: false,
            message: "Error interno de servidor",
            error: error.message,
        });
    }
};
exports.successPayMP = successPayMP;
//# sourceMappingURL=view.controller.js.map