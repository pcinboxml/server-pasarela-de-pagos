"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.normalizeShippingMethod = normalizeShippingMethod;
exports.isCourierShippingMethod = isCourierShippingMethod;
exports.resolveTrackingNumber = resolveTrackingNumber;
exports.buildCourierTrackingUrl = buildCourierTrackingUrl;
/** Métodos de envío por paquetería (guía de rastreo). */
const COURIER_SHIPPING_METHODS = new Set(["paqueteexpress", "estafeta"]);
function normalizeShippingMethod(method) {
    return String(method || "").trim().toLowerCase();
}
function isCourierShippingMethod(method) {
    return COURIER_SHIPPING_METHODS.has(normalizeShippingMethod(method));
}
function resolveTrackingNumber(...candidates) {
    for (const value of candidates) {
        const trimmed = String(value || "").trim();
        if (trimmed)
            return trimmed;
    }
    return "";
}
/**
 * URL pública de rastreo con la guía.
 * Estafeta: portal cs.estafeta.com (abre el resultado de la guía).
 * Paquete Express: página oficial de rastreo (el usuario puede pegar la guía
 * si el sitio no prellena el campo; la guía ya va en el cuerpo del correo).
 */
function buildCourierTrackingUrl(method, trackingNumber) {
    const guide = resolveTrackingNumber(trackingNumber);
    if (!guide || !isCourierShippingMethod(method))
        return null;
    const key = normalizeShippingMethod(method);
    if (key === "estafeta") {
        return `https://cs.estafeta.com/es/Tracking/searchByGet?wayBill=${encodeURIComponent(guide)}&wayBillType=1`;
    }
    if (key === "paqueteexpress") {
        // Sitio oficial; algunos clientes aceptan el query; si no, el usuario ve la guía en el correo.
        return `https://www.paquetexpress.com.mx/rastreo?trackingNumber=${encodeURIComponent(guide)}`;
    }
    return null;
}
//# sourceMappingURL=courier-shipping.util.js.map