"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.validateCheckout = exports.validateDelivery = exports.getCheckoutEligibility = exports.getCheckoutQuote = exports.getCalculateGroupQuote = void 0;
const paymentValidation_1 = require("../services/paymentValidation");
const checkout_stock_validation_service_1 = require("../services/checkout-stock-validation.service");
const techsmart_service_1 = require("../services/techsmart/techsmart.service");
const stock_validation_service_1 = require("../services/dicotech/stock-validation.service");
const utils_1 = require("../services/utils");
const shippingCalculation_service_1 = require("../services/shippingCalculation.service");
/**
 * Cotización server-side: precios de productos, envío y seguro.
 * Con `partial: true` calcula solo grupos con método de envío seleccionado.
 */
const getCalculateGroupQuote = async (req, res) => {
    const { products, selection } = req.body;
    if (!Array.isArray(products) || products.length === 0) {
        return res.status(400).json({
            ok: false,
            message: "La lista de productos no puede estar vacía.",
        });
    }
    if (!selection || typeof selection !== "object") {
        return res.status(400).json({
            ok: false,
            message: "Faltan opciones de entrega para el grupo.",
        });
    }
    try {
        const resolved = await (0, shippingCalculation_service_1.resolveProductsFromDatabase)(products, Number(req.idUser));
        if (!resolved.ok || !resolved.products) {
            return res.status(400).json({
                ok: false,
                message: resolved.message || "Productos inválidos",
            });
        }
        const costs = await (0, shippingCalculation_service_1.calculateGroupCosts)(resolved.products, {
            shipping_method: String(selection.shipping_method || ""),
            idAddress: selection.idAddress ?? null,
            wantsInsurance: selection.wantsInsurance ?? "no",
        }, Number(req.idUser));
        if (costs.error) {
            return res.status(400).json({
                ok: false,
                message: costs.error,
            });
        }
        return res.status(200).json({
            ok: true,
            message: "OK",
            data: (0, utils_1.parseBigInts)(costs),
        });
    }
    catch (error) {
        const message = error instanceof Error
            ? error.message
            : "No se pudo calcular el envío del grupo.";
        return res.status(400).json({ ok: false, message });
    }
};
exports.getCalculateGroupQuote = getCalculateGroupQuote;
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
            message: "Faltan las opciones de entrega. Configura envío o sucursal para continuar.",
        });
    }
    try {
        const sanitizedPurchase = await (0, paymentValidation_1.sanitizeDataPurchaseForProducts)(dataProduct, dataPurchase);
        const quote = await (0, paymentValidation_1.calculateOrderQuote)(Number(req.idUser), dataProduct, sanitizedPurchase, { partial: partial === true });
        return res.status(200).json({
            ok: true,
            message: "OK",
            data: (0, utils_1.parseBigInts)(quote),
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
const getCheckoutEligibility = async (req, res) => {
    const { dataProduct } = req.body;
    if (!Array.isArray(dataProduct) || dataProduct.length === 0) {
        return res.status(400).json({
            ok: false,
            message: "La lista de productos no puede estar vacía.",
        });
    }
    try {
        const data = await (0, paymentValidation_1.calculateShippingEligibility)(dataProduct);
        return res.status(200).json({ ok: true, message: "OK", data: (0, utils_1.parseBigInts)(data) });
    }
    catch (error) {
        const message = error instanceof Error
            ? error.message
            : "No se pudo calcular elegibilidad de envío.";
        return res.status(400).json({ ok: false, message });
    }
};
exports.getCheckoutEligibility = getCheckoutEligibility;
const validateDelivery = async (req, res) => {
    const { dataProduct, dataPurchase } = req.body;
    if (!Array.isArray(dataProduct) || dataProduct.length === 0) {
        return res.status(400).json({
            ok: false,
            message: "La lista de productos no puede estar vacía.",
        });
    }
    try {
        const sanitizedPurchase = await (0, paymentValidation_1.sanitizeDataPurchaseForProducts)(dataProduct, dataPurchase);
        const result = await (0, paymentValidation_1.validateDeliveryConfiguration)(dataProduct, sanitizedPurchase);
        return res.status(200).json({ ok: true, message: "OK", data: (0, utils_1.parseBigInts)(result) });
    }
    catch (error) {
        const message = error instanceof Error
            ? error.message
            : "No se pudo validar la configuración de entrega.";
        return res.status(400).json({ ok: false, message });
    }
};
exports.validateDelivery = validateDelivery;
const validateCheckout = async (req, res) => {
    const { dataProduct, dataPurchase, checkStock } = req.body;
    const shouldCheckStock = checkStock === true;
    if (!Array.isArray(dataProduct) || dataProduct.length === 0) {
        return res.status(400).json({
            ok: false,
            message: "La lista de productos no puede estar vacía.",
        });
    }
    if (!dataPurchase || typeof dataPurchase !== "object") {
        return res.status(400).json({
            ok: false,
            message: "Faltan las opciones de entrega. Configura envío o sucursal para continuar.",
        });
    }
    let quote;
    try {
        const sanitizedPurchase = await (0, paymentValidation_1.sanitizeDataPurchaseForProducts)(dataProduct, dataPurchase);
        const delivery = await (0, paymentValidation_1.validateDeliveryConfiguration)(dataProduct, sanitizedPurchase);
        if (!delivery.valid) {
            return res.status(400).json({
                ok: false,
                message: delivery.issues.map((issue) => issue.message).join(" "),
            });
        }
        quote = await (0, paymentValidation_1.calculateOrderQuote)(Number(req.idUser), dataProduct, sanitizedPurchase);
        if (shouldCheckStock) {
            await (0, checkout_stock_validation_service_1.validateCheckoutStockForItems)(dataProduct.map((item) => ({
                idProduct: Number(item.idProduct),
                idProductExt: item.idProductExt?.toString() ?? null,
                quantity: Number(item.quantity),
                storeId: item.storeId ?? null,
            })), { ...(req.headers.authorization ? { authHeader: req.headers.authorization } : {}) });
        }
        return res.status(200).json({
            ok: true,
            message: shouldCheckStock ? "Checkout válido" : "Entrega y cotización válidas",
            data: (0, utils_1.parseBigInts)({ quote, valid: true, stockChecked: shouldCheckStock }),
        });
    }
    catch (error) {
        if ((0, checkout_stock_validation_service_1.shouldBlockCheckoutOnStockError)(error)) {
            return res.status(400).json({
                ok: false,
                message: error instanceof Error ? error.message : "Stock insuficiente",
            });
        }
        if (error instanceof techsmart_service_1.TechSmartValidationError ||
            error instanceof stock_validation_service_1.DicotechValidationError ||
            error instanceof checkout_stock_validation_service_1.CheckoutStockValidationError) {
            console.warn("[checkout] Proveedor externo no disponible; validación parcial.", error instanceof Error ? error.message : error);
            return res.status(200).json({
                ok: true,
                message: "El proveedor externo no respondió a tiempo. Puedes continuar, pero verifica el stock antes de pagar.",
                data: (0, utils_1.parseBigInts)({
                    quote,
                    valid: true,
                    stockChecked: false,
                }),
            });
        }
        const message = error instanceof Error ? error.message : "No se pudo validar el checkout.";
        return res.status(400).json({ ok: false, message });
    }
};
exports.validateCheckout = validateCheckout;
//# sourceMappingURL=checkout.controller.js.map