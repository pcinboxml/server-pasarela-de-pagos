"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.calculateOrderQuote = calculateOrderQuote;
exports.calculateOrderTotal = calculateOrderTotal;
const prismaClient_1 = require("../db/prismaClient");
const TARIFAS_PAQUETE_EXPRESS = [
    { max: 5, price: 303 },
    { max: 10, price: 329 },
    { max: 15, price: 396 },
];
const ESTAFETA_SHIPPING_PRICE = 178.0;
const INSURANCE_RATE_PER_1000 = 17.4;
function roundMoney(value) {
    return Math.round((value + Number.EPSILON) * 100) / 100;
}
function isInsuranceEnabled(purchaseOption) {
    return (Boolean(purchaseOption?.seguroEnvio) ||
        Number(purchaseOption?.costoSeguroEnvio) > 0);
}
async function calculateGroupShipping(group, purchaseOption) {
    const { shipping_method, idAddress } = purchaseOption;
    if (!shipping_method || shipping_method === "sucursal") {
        return 0;
    }
    if (["envioLeon", "paqueteexpress", "estafeta"].includes(shipping_method) &&
        !idAddress) {
        throw new Error(`Se requiere dirección de entrega para el método ${shipping_method}`);
    }
    if (shipping_method === "envioLeon" && idAddress) {
        const addr = await prismaClient_1.prisma.addresses.findFirst({
            where: { idAddress: Number(idAddress), active: 1 },
        });
        if (addr) {
            const zone = await prismaClient_1.prisma.shippingbyzone.findFirst({
                where: { name: addr.city || "", active: 1 },
            });
            if (zone) {
                return Number(zone.price);
            }
        }
        return 0;
    }
    if (shipping_method === "paqueteexpress") {
        let totalVolWeight = 0;
        for (const p of group.products) {
            const volWeight = (Number(p.largo || 0) * Number(p.width || 0) * Number(p.height || 0)) /
                5000;
            totalVolWeight += Number(volWeight.toFixed(2)) * p.quantity;
        }
        const tarifa = TARIFAS_PAQUETE_EXPRESS.find((t) => totalVolWeight <= t.max);
        if (tarifa) {
            return tarifa.price;
        }
        if (totalVolWeight > 15) {
            return 396;
        }
        return 0;
    }
    if (shipping_method === "estafeta") {
        return ESTAFETA_SHIPPING_PRICE;
    }
    return 0;
}
function calculateGroupInsurance(group, purchaseOption) {
    if (group.providerId !== 3 || !isInsuranceEnabled(purchaseOption)) {
        return 0;
    }
    return Math.ceil(group.subtotal / 1000) * INSURANCE_RATE_PER_1000;
}
async function buildProductGroups(dataProduct) {
    const productIds = dataProduct.map((p) => Number(p.idProduct));
    const dbProducts = await prismaClient_1.prisma.products.findMany({
        where: {
            idProduct: { in: productIds },
            active: 1,
        },
    });
    const productMap = new Map();
    for (const p of dbProducts) {
        productMap.set(Number(p.idProduct), p);
    }
    const groups = {};
    for (const item of dataProduct) {
        const dbProduct = productMap.get(Number(item.idProduct));
        if (!dbProduct) {
            throw new Error(`Producto ${item.idProduct} no encontrado o inactivo`);
        }
        const storeId = item.storeId || "null";
        const providerId = Number(dbProduct.providerId);
        const groupKey = `${storeId}-${providerId}`;
        if (!groups[groupKey]) {
            groups[groupKey] = {
                storeId,
                providerId,
                products: [],
                subtotal: 0,
            };
        }
        const price = Number(dbProduct.price);
        const qty = Number(item.quantity);
        groups[groupKey].products.push({
            ...dbProduct,
            quantity: qty,
        });
        groups[groupKey].subtotal += price * qty;
    }
    return groups;
}
async function calculateOrderQuote(_userId, dataProduct, dataPurchase, options) {
    if (!Array.isArray(dataProduct) || dataProduct.length === 0) {
        throw new Error("La lista de productos no puede estar vacía.");
    }
    const partial = options?.partial === true;
    const groups = await buildProductGroups(dataProduct);
    let productSubtotal = 0;
    let shippingTotal = 0;
    let insuranceTotal = 0;
    const groupBreakdown = {};
    for (const [groupKey, group] of Object.entries(groups)) {
        productSubtotal += group.subtotal;
        const purchaseOption = dataPurchase?.[groupKey];
        const shippingMethod = purchaseOption?.shipping_method;
        if (!shippingMethod) {
            if (partial) {
                groupBreakdown[groupKey] = {
                    subtotal: roundMoney(group.subtotal),
                    shipping: 0,
                    insurance: 0,
                    configured: false,
                };
                continue;
            }
            throw new Error(`Falta configurar el método de entrega para el grupo ${groupKey}`);
        }
        if (!purchaseOption) {
            throw new Error(`Falta configurar opciones de entrega para el grupo ${groupKey}`);
        }
        const shipping = await calculateGroupShipping(group, purchaseOption);
        const insurance = calculateGroupInsurance(group, purchaseOption);
        shippingTotal += shipping;
        insuranceTotal += insurance;
        groupBreakdown[groupKey] = {
            subtotal: roundMoney(group.subtotal),
            shipping: roundMoney(shipping),
            insurance: roundMoney(insurance),
            configured: true,
        };
    }
    const grandTotal = productSubtotal + shippingTotal + insuranceTotal;
    return {
        productSubtotal: roundMoney(productSubtotal),
        shippingTotal: roundMoney(shippingTotal),
        insuranceTotal: roundMoney(insuranceTotal),
        grandTotal: roundMoney(grandTotal),
        groups: groupBreakdown,
    };
}
async function calculateOrderTotal(userId, dataProduct, dataPurchase) {
    const quote = await calculateOrderQuote(userId, dataProduct, dataPurchase);
    return {
        productSubtotal: quote.productSubtotal,
        shippingTotal: quote.shippingTotal,
        insuranceTotal: quote.insuranceTotal,
        grandTotal: quote.grandTotal,
    };
}
//# sourceMappingURL=paymentValidation.js.map