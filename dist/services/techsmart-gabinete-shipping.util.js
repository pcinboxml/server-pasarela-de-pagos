"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.isTechSmartGabineteProduct = isTechSmartGabineteProduct;
exports.splitProductsByTechSmartGabinete = splitProductsByTechSmartGabinete;
exports.sumInsuranceForProducts = sumInsuranceForProducts;
exports.sumInsuranceWithGabineteUnits = sumInsuranceWithGabineteUnits;
exports.isPaqueteExpressAvailableForGroup = isPaqueteExpressAvailableForGroup;
exports.isEstafetaAvailableForGroup = isEstafetaAvailableForGroup;
exports.isCarrierMethodAvailableForProducts = isCarrierMethodAvailableForProducts;
const core_1 = require("@pcinbox/core");
function isTechSmartGabineteProduct(product) {
    if (Number(product.providerId) !== core_1.TECHSMART_PROVIDER_ID) {
        return false;
    }
    const categoryName = String(product.categoryName || "").toLowerCase();
    if (categoryName.includes("gabinete")) {
        return true;
    }
    const haystack = `${product.name || ""} ${product.sku || ""} ${product.description || ""}`.toLowerCase();
    return haystack.includes("gabinete");
}
function splitProductsByTechSmartGabinete(products) {
    const gabineteUnits = [];
    const otherProducts = [];
    for (const product of products) {
        if (!isTechSmartGabineteProduct(product)) {
            otherProducts.push(product);
            continue;
        }
        const quantity = Math.max(1, Number(product.quantity || 1));
        for (let unitIndex = 0; unitIndex < quantity; unitIndex += 1) {
            gabineteUnits.push({ ...product, quantity: 1 });
        }
    }
    return { gabineteUnits, otherProducts };
}
function sumInsuranceForProducts(products, ratePer1000) {
    const subtotal = products.reduce((sum, product) => sum + Number(product.price || 0) * Math.max(1, Number(product.quantity || 1)), 0);
    if (subtotal < 1) {
        return 0;
    }
    return Math.ceil(subtotal / 1000) * ratePer1000;
}
/** Seguro: cada gabinete TechSmart por unidad; el resto del grupo en un solo bloque. */
function sumInsuranceWithGabineteUnits(gabineteUnits, otherProducts, ratePer1000) {
    let insurance = 0;
    for (const unit of gabineteUnits) {
        insurance += sumInsuranceForProducts([unit], ratePer1000);
    }
    if (otherProducts.length > 0) {
        insurance += sumInsuranceForProducts(otherProducts, ratePer1000);
    }
    return insurance;
}
function calcVolumetricWeightKg(products) {
    let totalVolWeight = 0;
    for (const product of products) {
        const volWeight = (Number(product.largo || 0) *
            Number(product.width || 0) *
            Number(product.height || 0)) /
            5000;
        totalVolWeight +=
            Number(volWeight.toFixed(2)) * Math.max(1, Number(product.quantity || 1));
    }
    return totalVolWeight;
}
function eachShipmentWithinKgLimit(products, maxKg) {
    const { gabineteUnits, otherProducts } = splitProductsByTechSmartGabinete(products);
    const shipments = gabineteUnits.map((unit) => [unit]);
    if (otherProducts.length > 0) {
        shipments.push(otherProducts);
    }
    if (shipments.length === 0) {
        return false;
    }
    return shipments.every((shipment) => calcVolumetricWeightKg(shipment) <= maxKg);
}
function isPaqueteExpressAvailableForGroup(products) {
    return eachShipmentWithinKgLimit(products, 15);
}
function isEstafetaAvailableForGroup(products) {
    return eachShipmentWithinKgLimit(products, 5);
}
function isCarrierMethodAvailableForProducts(products, method) {
    if (method === "estafeta") {
        return isEstafetaAvailableForGroup(products);
    }
    if (method === "paqueteexpress") {
        return isPaqueteExpressAvailableForGroup(products);
    }
    return true;
}
//# sourceMappingURL=techsmart-gabinete-shipping.util.js.map