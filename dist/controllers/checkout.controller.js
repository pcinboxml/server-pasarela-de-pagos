"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.validateCheckout = exports.getCheckoutQuote = void 0;
const paymentValidation_1 = require("../services/paymentValidation");
const stock_validation_service_1 = require("../services/techsmart/stock-validation.service");
const techsmart_service_1 = require("../services/techsmart/techsmart.service");
/**
 * Cotización server-side: precios de productos, envío y seguro.
 * Con `partial: true` calcula solo grupos con método de envío seleccionado.
 */
const getCheckoutQuote = async (req, res) => {
    const { dataProduct, dataPurchase, partial } = req.body;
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
        const quote = await (0, paymentValidation_1.calculateOrderQuote)(Number(req.idUser), dataProduct, dataPurchase, { partial: partial === true });
        return res.status(200).json({
            ok: true,
            message: "OK",
            data: quote,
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
const validateCheckout = async (req, res) => {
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
        const quote = await (0, paymentValidation_1.calculateOrderQuote)(Number(req.idUser), dataProduct, dataPurchase);
        await (0, stock_validation_service_1.validateTechSmartStockForCheckoutItems)(dataProduct.map((item) => ({
            idProduct: Number(item.idProduct),
            idProductExt: item.idProductExt?.toString() ?? null,
            quantity: Number(item.quantity),
            providerId: Number(item.providerId),
        })));
        return res.status(200).json({
            ok: true,
            message: "Checkout válido",
            data: { quote, valid: true },
        });
    }
    catch (error) {
        if (error instanceof techsmart_service_1.TechSmartValidationError) {
            return res.status(400).json({ ok: false, message: error.message });
        }
        const message = error instanceof Error ? error.message : "No se pudo validar el checkout.";
        return res.status(400).json({ ok: false, message });
    }
};
exports.validateCheckout = validateCheckout;
//# sourceMappingURL=checkout.controller.js.map