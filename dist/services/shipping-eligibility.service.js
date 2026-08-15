"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.ESTAFETA_SHIPPING_PRICE = exports.TARIFAS_PAQUETE_EXPRESS = exports.LEON_DELIVERY_CITIES = exports.LEON_MIN_ORDER_AMOUNT = void 0;
exports.isLeonDeliveryCity = isLeonDeliveryCity;
exports.computeVolumetricKg = computeVolumetricKg;
exports.buildGroupShippingEligibility = buildGroupShippingEligibility;
exports.validateAddressForShippingMethod = validateAddressForShippingMethod;
const prismaClient_1 = require("../db/prismaClient");
const shipping_constants_1 = require("../constants/shipping.constants");
const techsmart_gabinete_shipping_util_1 = require("./techsmart-gabinete-shipping.util");
exports.LEON_MIN_ORDER_AMOUNT = 1000;
exports.LEON_DELIVERY_CITIES = [
    "León de los Aldama",
    "Irapuato",
    "Silao",
    "Guanajuato",
    "San Felipe",
    "Dolores Hgo. Cuna de la Indep. Nal.",
    "San miguel de Allende",
    "Salamanca",
    "San Francisco del Rincón",
    "Purísima del Rincón",
    "Pénjamo",
    "Cuerámaro",
    "Abasolo",
];
const TARIFAS_PAQUETE_EXPRESS = [
    { max: 5, price: 303 },
    { max: 10, price: 329 },
    { max: 15, price: 396 },
];
exports.TARIFAS_PAQUETE_EXPRESS = TARIFAS_PAQUETE_EXPRESS;
const ESTAFETA_SHIPPING_PRICE = 178;
exports.ESTAFETA_SHIPPING_PRICE = ESTAFETA_SHIPPING_PRICE;
const VOLUMETRIC_FACTOR = 5000;
const MAX_PE_VOLUMETRIC_KG = 15;
const MAX_ESTAFETA_VOLUMETRIC_KG = 5;
function isDigitalLicenseProduct(product) {
    const licenseType = String(product?.licenseType || "").toLowerCase();
    return (licenseType === "windows" ||
        licenseType === "antivirus" ||
        licenseType === "office");
}
function roundMoney(value) {
    return Math.round((value + Number.EPSILON) * 100) / 100;
}
function normalizeCity(city) {
    return String(city || "")
        .trim()
        .toLowerCase();
}
function isLeonDeliveryCity(city) {
    const normalized = normalizeCity(city);
    return exports.LEON_DELIVERY_CITIES.some((name) => normalizeCity(name) === normalized);
}
function computeVolumetricKg(products) {
    let total = 0;
    for (const product of products) {
        const unitVol = (Number(product.largo || 0) *
            Number(product.width || 0) *
            Number(product.height || 0)) /
            VOLUMETRIC_FACTOR;
        total += Number(unitVol.toFixed(2)) * Number(product.quantity || 1);
    }
    return roundMoney(total);
}
function buildGroupShippingEligibility(group) {
    const volumetricKg = computeVolumetricKg(group.products);
    const allDigital = group.products.length > 0 &&
        group.products.every(isDigitalLicenseProduct);
    const carrierShipping = (0, shipping_constants_1.isCarrierShippingProvider)(group.providerId);
    const peAvailable = !allDigital &&
        carrierShipping &&
        (0, techsmart_gabinete_shipping_util_1.isPaqueteExpressAvailableForGroup)(group.products);
    const estafetaAvailable = !allDigital &&
        carrierShipping &&
        (0, techsmart_gabinete_shipping_util_1.isEstafetaAvailableForGroup)(group.products);
    const peTarifa = peAvailable
        ? TARIFAS_PAQUETE_EXPRESS.find((t) => volumetricKg <= t.max) ??
            TARIFAS_PAQUETE_EXPRESS[0]
        : null;
    return {
        providerId: group.providerId,
        storeId: group.storeId,
        subtotal: roundMoney(group.subtotal),
        volumetricKg,
        methods: {
            sucursal: {
                available: !allDigital,
                estimatedCost: 0,
                ...(allDigital
                    ? { reason: "Este grupo es de licencias digitales" }
                    : {}),
            },
            envioLeon: {
                available: !allDigital &&
                    (0, shipping_constants_1.isPcinboxProvider)(group.providerId) &&
                    group.subtotal >= exports.LEON_MIN_ORDER_AMOUNT,
                minOrder: exports.LEON_MIN_ORDER_AMOUNT,
                estimatedCost: null,
                ...(allDigital
                    ? { reason: "Este grupo es de licencias digitales" }
                    : (0, shipping_constants_1.isPcinboxProvider)(group.providerId) &&
                        group.subtotal < exports.LEON_MIN_ORDER_AMOUNT
                        ? {
                            reason: `Monto mínimo $${exports.LEON_MIN_ORDER_AMOUNT} para envío PCinBOX`,
                        }
                        : {}),
            },
            paqueteexpress: {
                available: peAvailable,
                exceeded: !peAvailable,
                volumetricKg,
                estimatedCost: peTarifa?.price ?? null,
                ...(!peAvailable
                    ? {
                        reason: allDigital
                            ? "Este grupo es de licencias digitales"
                            : "Algún paquete excede el límite de Paquete Express (15 kg por guía)",
                    }
                    : {}),
            },
            estafeta: {
                available: estafetaAvailable,
                exceeded: !estafetaAvailable,
                volumetricKg,
                estimatedCost: estafetaAvailable ? ESTAFETA_SHIPPING_PRICE : null,
                ...(!estafetaAvailable
                    ? {
                        reason: allDigital
                            ? "Este grupo es de licencias digitales"
                            : "Algún paquete excede el límite de Estafeta (5 kg por guía)",
                    }
                    : {}),
            },
            digital: {
                available: allDigital,
                estimatedCost: 0,
                ...(!allDigital
                    ? {
                        reason: "Solo aplica cuando todos los productos del grupo son licencias digitales",
                    }
                    : {}),
            },
        },
        insuranceAvailable: !allDigital && carrierShipping && peAvailable,
    };
}
function resolveIdAddress(value) {
    if (value == null || value === "")
        return null;
    const n = Number(value);
    return Number.isFinite(n) && n > 0 ? n : null;
}
function shippingMethodNeedsAddress(method) {
    return ["envioLeon", "paqueteexpress", "estafeta"].includes(method);
}
async function validateAddressForShippingMethod(shippingMethod, idAddress, group) {
    if (!shippingMethod ||
        shippingMethod === "sucursal" ||
        shippingMethod === "digital") {
        return;
    }
    if (shippingMethodNeedsAddress(shippingMethod) && !resolveIdAddress(idAddress)) {
        throw new Error(`Se requiere dirección de entrega para el método ${shippingMethod}`);
    }
    const addressId = resolveIdAddress(idAddress);
    if (shippingMethod === "envioLeon") {
        if (!(0, shipping_constants_1.isPcinboxProvider)(group.providerId)) {
            throw new Error("Envío personalizado PCinBOX no aplica a este grupo de productos");
        }
        if (group.subtotal < exports.LEON_MIN_ORDER_AMOUNT) {
            throw new Error(`El monto mínimo para envío PCinBOX es $${exports.LEON_MIN_ORDER_AMOUNT}`);
        }
        const addr = await prismaClient_1.prisma.addresses.findFirst({
            where: { idAddress: Number(addressId), active: 1 },
        });
        if (!addr) {
            throw new Error("Dirección de entrega no válida");
        }
        if (!isLeonDeliveryCity(addr.city)) {
            throw new Error("La dirección seleccionada no está en la zona de envío PCinBOX");
        }
    }
}
//# sourceMappingURL=shipping-eligibility.service.js.map