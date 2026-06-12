"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.getCheckoutQuote = void 0;
const paymentValidation_1 = require("../services/paymentValidation");
/**
 * Cotización server-side: precios de productos, envío y seguro.
 * El cliente solo muestra estos valores; el cobro usa el mismo cálculo en preference/link.
 */
const getCheckoutQuote = async (req, res) => {
    const { dataProduct, dataPurchase } = req.body;
    if (!Array.isArray(dataProduct) || dataProduct.length === 0) {
        return res.status(400).json({
            ok: false,
            message: "La lista de productos no puede estar vacía.",
        });
    }
    if (!dataPurchase || typeof dataPurchase !== "object") {
        return res.status(400).json({
            ok: false,
            message: "Faltan opciones de entrega (dataPurchase).",
        });
    }
    try {
        const calculated = await (0, paymentValidation_1.calculateOrderTotal)(Number(req.idUser), dataProduct, dataPurchase);
        return res.status(200).json({
            ok: true,
            message: "OK",
            data: calculated,
        });
    }
    catch (error) {
        return res.status(400).json({
            ok: false,
            message: error?.message || "No se pudo calcular la cotización.",
        });
    }
};
exports.getCheckoutQuote = getCheckoutQuote;
//# sourceMappingURL=checkout.controller.js.map