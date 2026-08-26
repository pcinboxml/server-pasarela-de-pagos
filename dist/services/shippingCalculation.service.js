"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.PAQUETE_EXPRESS_TARIFAS = exports.ESTAFETA_FIXED_COST = void 0;
exports.calcInsuranceCost = calcInsuranceCost;
exports.calcVolumetricShipping = calcVolumetricShipping;
exports.sumProductVolume = sumProductVolume;
exports.sumGroupSubtotal = sumGroupSubtotal;
exports.groupProducts = groupProducts;
exports.getZoneShippingCost = getZoneShippingCost;
exports.calculateGroupCosts = calculateGroupCosts;
exports.resolveProductsFromDatabase = resolveProductsFromDatabase;
exports.buildValidatedDataPurchase = buildValidatedDataPurchase;
exports.validatePaymentAmount = validatePaymentAmount;
exports.validateSimpleShippingPayment = validateSimpleShippingPayment;
exports.validatePickupPaymentAmount = validatePickupPaymentAmount;
const prismaClient_1 = require("../db/prismaClient");
const deliveryGroupKey_1 = require("../utils/deliveryGroupKey");
const checkoutDraft_service_1 = require("./checkoutDraft.service");
const checkout_stock_validation_service_1 = require("./checkout-stock-validation.service");
const techsmart_gabinete_shipping_util_1 = require("./techsmart-gabinete-shipping.util");
exports.ESTAFETA_FIXED_COST = 178.0;
exports.PAQUETE_EXPRESS_TARIFAS = [
    { max: 5, price: 303 },
    { max: 10, price: 329 },
    { max: 15, price: 396 },
];
const VOLUMETRIC_FACTOR = 5000;
function calcInsuranceCost(subtotal) {
    if (subtotal < 1)
        return 0;
    return (0, techsmart_gabinete_shipping_util_1.sumInsuranceForProducts)([{ price: subtotal, quantity: 1 }], 17.4);
}
function calcPaqueteExpressShippingForProducts(products) {
    const volume = sumProductVolume(products);
    const volumetric = calcVolumetricShipping(volume);
    if (volumetric.excede) {
        return 0;
    }
    return volumetric.price;
}
function calcVolumetricShipping(volumenCm3) {
    const pesoVolumetrico = Math.ceil(Number(volumenCm3) / VOLUMETRIC_FACTOR);
    const tarifa = exports.PAQUETE_EXPRESS_TARIFAS.find((t) => pesoVolumetrico <= t.max);
    return {
        tarifa: tarifa ?? null,
        pesoVolumetrico,
        excede: !tarifa,
        price: tarifa?.price ?? 0,
    };
}
function sumProductVolume(products) {
    return products.reduce((total, item) => {
        const w = Number(item.width) || 0;
        const h = Number(item.height) || 0;
        const l = Number(item.largo) || 0;
        const qty = Number(item.quantity) || 1;
        return total + w * h * l * qty;
    }, 0);
}
function sumGroupSubtotal(products) {
    const total = products
        .filter((item) => (Number(item.quantity) || 0) > 0)
        .reduce((sum, item) => sum + Number(item.price || 0) * (Number(item.quantity) || 1), 0);
    return Math.round((total + Number.EPSILON) * 100) / 100;
}
function groupProducts(products) {
    const groups = {};
    for (const product of products) {
        const key = (0, deliveryGroupKey_1.buildDeliveryGroupKey)({
            storeId: product.storeId,
            providerId: product.providerId,
            licenseType: product.licenseType,
        });
        if (!groups[key])
            groups[key] = [];
        groups[key].push(product);
    }
    return groups;
}
async function getZoneShippingCost(idAddress, userId) {
    if (!idAddress)
        return 0;
    const slcAddress = await prismaClient_1.prisma.addresses.findFirst({
        where: {
            idAddress: Number(idAddress),
            active: 1,
            ...(userId ? { userId: BigInt(userId) } : {}),
        },
    });
    if (!slcAddress?.city)
        return 0;
    const findZone = await prismaClient_1.prisma.shippingbyzone.findFirst({
        where: { name: slcAddress.city },
    });
    return findZone?.price ? Number(findZone.price) : 0;
}
async function calculateGroupCosts(products, selection, userId) {
    const method = selection.shipping_method;
    let shippingCost = 0;
    let insuranceCost = 0;
    if (method === "sucursal" || method === "digital") {
        return { shippingCost: 0, insuranceCost: 0, totalExtra: 0 };
    }
    if (method === "estafeta") {
        if (!(0, techsmart_gabinete_shipping_util_1.isEstafetaAvailableForGroup)(products)) {
            if ((0, techsmart_gabinete_shipping_util_1.isPaqueteExpressAvailableForGroup)(products)) {
                return {
                    shippingCost: 0,
                    insuranceCost: 0,
                    totalExtra: 0,
                    error: "Estafeta ya no aplica por el peso del paquete (máx. 5 kg por guía). Elige Paquete Express u otra opción.",
                };
            }
            return {
                shippingCost: 0,
                insuranceCost: 0,
                totalExtra: 0,
                error: "Estafeta ya no aplica por el peso del paquete. Configura otra forma de entrega.",
            };
        }
        const { gabineteUnits, otherProducts } = (0, techsmart_gabinete_shipping_util_1.splitProductsByTechSmartGabinete)(products);
        shippingCost =
            gabineteUnits.length * exports.ESTAFETA_FIXED_COST +
                (otherProducts.length > 0 ? exports.ESTAFETA_FIXED_COST : 0);
    }
    else if (method === "envioLeon") {
        shippingCost = await getZoneShippingCost(selection.idAddress, userId);
    }
    else if (method === "paqueteexpress") {
        if (!(0, techsmart_gabinete_shipping_util_1.isPaqueteExpressAvailableForGroup)(products)) {
            return {
                shippingCost: 0,
                insuranceCost: 0,
                totalExtra: 0,
                error: "Peso volumétrico excede el límite de Paquete Express",
            };
        }
        const { gabineteUnits, otherProducts } = (0, techsmart_gabinete_shipping_util_1.splitProductsByTechSmartGabinete)(products);
        let gabineteShipping = 0;
        for (const unit of gabineteUnits) {
            gabineteShipping += calcPaqueteExpressShippingForProducts([unit]);
        }
        let otherShipping = 0;
        if (otherProducts.length > 0) {
            const volume = sumProductVolume(otherProducts);
            const volumetric = calcVolumetricShipping(volume);
            if (volumetric.excede) {
                return {
                    shippingCost: 0,
                    insuranceCost: 0,
                    totalExtra: 0,
                    error: "Peso volumétrico excede el límite de Paquete Express",
                };
            }
            otherShipping = volumetric.price;
        }
        shippingCost = gabineteShipping + otherShipping;
    }
    if ((method === "paqueteexpress" || method === "estafeta") &&
        selection.wantsInsurance === "si") {
        const { gabineteUnits, otherProducts } = (0, techsmart_gabinete_shipping_util_1.splitProductsByTechSmartGabinete)(products);
        insuranceCost = (0, techsmart_gabinete_shipping_util_1.sumInsuranceWithGabineteUnits)(gabineteUnits, otherProducts, 17.4);
    }
    shippingCost = Math.round(shippingCost * 100) / 100;
    insuranceCost = Math.round(insuranceCost * 100) / 100;
    return {
        shippingCost,
        insuranceCost,
        totalExtra: Math.round((shippingCost + insuranceCost) * 100) / 100,
    };
}
async function loadActiveCartItems(userId) {
    const cart = await prismaClient_1.prisma.carts.findFirst({
        where: { userId: Number(userId) },
    });
    if (!cart)
        return [];
    return (prismaClient_1.prisma.cart_items || prismaClient_1.prisma.cartItems).findMany({
        where: { carId: cart.idCart, active: 1 },
    });
}
async function resolveProductsFromDatabase(clientProducts, userId) {
    if (!clientProducts?.length) {
        return { ok: false, message: "No hay productos en la compra" };
    }
    const draft = await (0, checkoutDraft_service_1.readCheckoutDraft)(userId);
    const cartItems = await loadActiveCartItems(userId);
    const isBuyNow = draft?.checkoutMode === "buy_now" && draft.buyNow;
    const resolved = [];
    const productIds = [
        ...new Set(clientProducts
            .map((item) => Number(item.idProduct))
            .filter((id) => Number.isFinite(id) && id > 0)),
    ];
    const dbProducts = await prismaClient_1.prisma.products.findMany({
        where: {
            idProduct: { in: productIds.map((id) => BigInt(id)) },
            active: 1,
        },
        select: {
            idProduct: true,
            price: true,
            stock: true,
            width: true,
            height: true,
            largo: true,
            providerId: true,
            name: true,
            licenseType: true,
        },
    });
    const dbById = new Map(dbProducts.map((row) => [Number(row.idProduct), row]));
    for (const item of clientProducts) {
        const idProduct = Number(item.idProduct);
        const qty = Number(item.quantity) || 0;
        if (!idProduct || Number.isNaN(idProduct) || qty <= 0) {
            return {
                ok: false,
                message: `Cantidad inválida para producto ${item.idProduct}`,
            };
        }
        const dbProduct = dbById.get(idProduct);
        if (!dbProduct) {
            return {
                ok: false,
                message: `Producto ${item.idProduct} no encontrado`,
            };
        }
        if (Number(dbProduct.stock) < qty) {
            return {
                ok: false,
                message: `Stock insuficiente para producto ${item.idProduct}`,
            };
        }
        let storeId = item.storeId ?? null;
        if (isBuyNow && Number(draft.buyNow.idProduct) === idProduct) {
            storeId = draft.buyNow.storeId ?? storeId;
        }
        else {
            const cartItem = cartItems.find((cartRow) => {
                const isProductMatch = Number(cartRow.productId) === idProduct;
                if (!isProductMatch)
                    return false;
                if (storeId != null && cartRow.storeId != null) {
                    return Number(cartRow.storeId) === Number(storeId);
                }
                return true;
            });
            if (!cartItem && !isBuyNow) {
                return {
                    ok: false,
                    message: `El producto ${item.idProduct} no está en el carrito activo`,
                };
            }
            if (cartItem) {
                const cartStoreId = cartItem.storeId;
                if (storeId != null &&
                    cartStoreId != null &&
                    Number(storeId) !== Number(cartStoreId)) {
                    return {
                        ok: false,
                        message: `Sucursal inválida para producto ${item.idProduct}`,
                    };
                }
                storeId = cartStoreId ?? storeId;
            }
        }
        resolved.push({
            idProduct: String(idProduct),
            name: dbProduct.name,
            price: String(dbProduct.price),
            quantity: qty,
            providerId: String(dbProduct.providerId ?? ""),
            storeId,
            width: dbProduct.width,
            height: dbProduct.height,
            largo: dbProduct.largo,
            licenseType: dbProduct.licenseType ?? null,
        });
    }
    return { ok: true, products: resolved };
}
async function buildValidatedDataPurchase(products, draftDeliveryGroups, userId) {
    const grouped = groupProducts(products);
    const dataPurchase = {};
    let extras = 0;
    for (const [groupKey, groupProducts] of Object.entries(grouped)) {
        const selection = draftDeliveryGroups[groupKey];
        if (!selection?.shipping_method) {
            return {
                ok: false,
                message: `Falta método de entrega en checkout para ${groupKey}`,
            };
        }
        const costs = await calculateGroupCosts(groupProducts, {
            shipping_method: selection.shipping_method,
            idAddress: selection.idAddress ?? null,
            wantsInsurance: selection.wantsInsurance ?? "no",
        }, userId);
        if (costs.error) {
            return {
                ok: false,
                message: costs.error ?? "Error al calcular envío",
            };
        }
        extras += costs.totalExtra;
        dataPurchase[groupKey] = {
            shipping_method: selection.shipping_method,
            idAddress: selection.idAddress ?? null,
            wantsInsurance: selection.wantsInsurance ?? "no",
            costoEnvioProductByZone: costs.shippingCost,
            costoSeguroEnvio: costs.insuranceCost,
        };
    }
    return {
        ok: true,
        dataPurchase,
        shippingExtras: Math.round(extras * 100) / 100,
    };
}
async function validatePaymentAmount(amount, dataProduct, dataPurchase, userId) {
    if (!dataProduct?.length || !dataPurchase) {
        return { ok: false, message: "Falta configurar la entrega (envío o sucursal) para continuar." };
    }
    if (!userId || Number.isNaN(Number(userId))) {
        return { ok: false, message: "Usuario no válido para validar el pago" };
    }
    const numericAmount = Number(amount);
    if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
        return { ok: false, message: "El monto de pago no es válido. Vuelve al resumen e inténtalo de nuevo." };
    }
    const resolvedProducts = await resolveProductsFromDatabase(dataProduct, userId);
    if (!resolvedProducts.ok || !resolvedProducts.products) {
        return { ok: false, message: resolvedProducts.message ?? "Productos inválidos" };
    }
    const products = resolvedProducts.products;
    try {
        await (0, checkout_stock_validation_service_1.validateCheckoutStockForItems)(products.map((item) => ({
            idProduct: Number(item.idProduct),
            quantity: Number(item.quantity),
            providerId: item.providerId != null ? Number(item.providerId) : null,
            storeId: item.storeId ?? null,
        })));
    }
    catch (error) {
        return {
            ok: false,
            message: error instanceof Error
                ? error.message
                : "Stock insuficiente para completar la compra",
        };
    }
    const grouped = groupProducts(products);
    const groupKeys = Object.keys(grouped);
    const draft = await (0, checkoutDraft_service_1.readCheckoutDraft)(userId);
    const draftValidation = (0, checkoutDraft_service_1.validateDeliverySelectionsAgainstDraft)(dataPurchase, draft, groupKeys);
    if (!draftValidation.ok) {
        return { ok: false, message: draftValidation.message ?? "Entrega inválida" };
    }
    const validatedPurchase = await buildValidatedDataPurchase(products, draft.deliveryGroups, userId);
    if (!validatedPurchase.ok || !validatedPurchase.dataPurchase) {
        return { ok: false, message: validatedPurchase.message ?? "Cotización inválida" };
    }
    const subtotal = sumGroupSubtotal(products);
    const extras = validatedPurchase.shippingExtras ?? 0;
    const expectedAmount = Math.round((subtotal + extras) * 100) / 100;
    const roundedAmount = Math.round(numericAmount * 100) / 100;
    if (Math.abs(expectedAmount - roundedAmount) > 0.02) {
        return {
            ok: false,
            message: "El total cambió. Actualizamos el monto; vuelve a confirmar antes de pagar.",
            expectedAmount,
            shippingExtras: extras,
            subtotal,
        };
    }
    return {
        ok: true,
        expectedAmount,
        shippingExtras: extras,
        subtotal,
        dataPurchase: validatedPurchase.dataPurchase,
        dataProduct: products,
    };
}
async function validateSimpleShippingPayment(amount, dataProduct, userId, options = {}) {
    const numericAmount = Number(amount);
    if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
        return { ok: false, message: "El monto de pago no es válido. Vuelve al resumen e inténtalo de nuevo." };
    }
    const resolvedProducts = await resolveProductsFromDatabase(dataProduct, userId);
    if (!resolvedProducts.ok || !resolvedProducts.products) {
        return { ok: false, message: resolvedProducts.message ?? "Productos inválidos" };
    }
    const products = resolvedProducts.products;
    const subtotal = sumGroupSubtotal(products);
    const shippingMethod = options.shipping_method ?? "sucursal";
    const costs = await calculateGroupCosts(products, {
        shipping_method: shippingMethod,
        idAddress: options.idAddress ?? null,
        wantsInsurance: options.wantsInsurance ?? "no",
    }, userId);
    if (costs.error) {
        return { ok: false, message: costs.error ?? "Error al calcular envío" };
    }
    const expectedAmount = Math.round((subtotal + costs.totalExtra) * 100) / 100;
    const roundedAmount = Math.round(numericAmount * 100) / 100;
    if (Math.abs(expectedAmount - roundedAmount) > 0.02) {
        return {
            ok: false,
            message: "El total cambió. Actualizamos el monto; vuelve a confirmar antes de pagar.",
            expectedAmount,
            shippingExtras: costs.totalExtra,
            subtotal,
        };
    }
    return {
        ok: true,
        expectedAmount,
        shippingExtras: costs.totalExtra,
        subtotal,
        dataProduct: products,
    };
}
async function validatePickupPaymentAmount(amount, dataProduct, userId) {
    return validateSimpleShippingPayment(amount, dataProduct, userId, {
        shipping_method: "sucursal",
    });
}
//# sourceMappingURL=shippingCalculation.service.js.map