"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.getPaymentInstallments = exports.checkoutReturnRedirect = exports.getPaymentById = exports.webHookMP = exports.preferencePago = void 0;
const mercadopago_1 = require("mercadopago");
const prismaClient_1 = require("../db/prismaClient");
const socket_handler_1 = require("./../socket/socket.handler");
const mercadopago_2 = require("../config/mercadopago");
const order_rollback_util_1 = require("../utils/order-rollback.util");
const utils_1 = require("../services/utils");
const paymentWebhook_service_1 = require("../services/paymentWebhook.service");
const shippingCalculation_service_1 = require("../services/shippingCalculation.service");
const order_shipment_service_1 = require("../services/order-shipment.service");
const mercadopagoWebhook_service_1 = require("../services/mercadopagoWebhook.service");
const mercadopago_helpers_1 = require("../utils/mercadopago.helpers");
const axios_1 = __importDefault(require("axios"));
function resolveAuthenticatedUserId(req, bodyUserId) {
    const authUserId = Number(req.idUser);
    if (!authUserId || Number.isNaN(authUserId))
        return null;
    const requested = Number(bodyUserId);
    if (requested && !Number.isNaN(requested) && requested !== authUserId) {
        return null;
    }
    return authUserId;
}
const preferencePago = async (req, res) => {
    let createdOrderId = null;
    try {
        const { dataPurchase, amount, dataProduct, requiredFactura } = req.body;
        const userId = resolveAuthenticatedUserId(req, req.body?.userId);
        if (!userId || !dataPurchase || !dataProduct) {
            return res.status(userId ? 400 : 403).json({
                ok: false,
                message: userId ? "Faltan campos por enviar" : "Usuario no autorizado",
            });
        }
        const numericAmount = Number(amount);
        if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
            return res.status(400).json({ ok: false, message: "Monto inválido" });
        }
        const roundedAmount = Math.round(numericAmount * 100) / 100;
        const amountValidation = await (0, shippingCalculation_service_1.validatePaymentAmount)(roundedAmount, dataProduct, dataPurchase, userId);
        if (!amountValidation.ok) {
            return res.status(400).json({
                ok: false,
                message: amountValidation.message,
            });
        }
        const trustedPurchase = amountValidation.dataPurchase ?? dataPurchase;
        const trustedProducts = amountValidation.dataProduct ?? dataProduct;
        const newDataPurchase = (0, order_shipment_service_1.parsePurchaseGroupEntries)(trustedPurchase);
        const order = await prismaClient_1.prisma.order.create({
            data: {
                userId: Number(userId),
                totalAmount: roundedAmount,
                status: "payment_pending",
                pay_method: "mercadopago",
                createdAt: new Date(),
                paidAtOxxo: null,
                requiredFactura: requiredFactura == true ? 1 : 0,
            },
        });
        createdOrderId = Number(order.idOrder);
        const shippingExtras = Math.round((amountValidation.shippingExtras ?? 0) * 100) / 100;
        const mpItems = trustedProducts.map((product) => ({
            id: String(product?.idProduct),
            title: product?.name,
            quantity: Number(product?.quantity),
            unit_price: Number(product?.price),
        }));
        const roundedExtras = shippingExtras;
        if (roundedExtras > 0) {
            mpItems.push({
                id: "envio-seguro",
                title: "Envío y seguro",
                quantity: 1,
                unit_price: roundedExtras,
            });
        }
        const response = await new mercadopago_1.Preference(mercadopago_2.sdkMp).create({
            body: {
                items: mpItems,
                payment_methods: {
                    excluded_payment_types: [
                        { id: "ticket" }, // ❌ efectivo
                        { id: "bank_transfer" }, // ❌ SPEI
                        { id: "atm" }, // ❌ cajeros
                        { id: "debit_card" }, // ❌ débito
                    ],
                    installments: 6, // solo aplica a tarjetas de crédito
                    // no definimos excluded_payment_methods para que saldo funcione
                },
                metadata: {
                    id_order: Number(order.idOrder),
                    id_user: Number(userId),
                    idOrder: Number(order.idOrder),
                    idUser: Number(userId),
                },
                notification_url: (0, mercadopagoWebhook_service_1.resolveMercadoPagoWebhookUrl)(),
                back_urls: {
                    // success: "https://colt-fierce-eugena.ngrok-free.dev/estatusMP", //Pruebas
                    success: `${process.env.BASE_URL_APP_CLIENT || ""}/estatusMP`,
                },
                auto_return: "approved",
            },
        });
        if (response) {
            await prismaClient_1.prisma.order.updateMany({
                where: {
                    idOrder: order.idOrder,
                },
                data: {
                    idPreferenceMP: response.id.toString(),
                },
            });
            await prismaClient_1.prisma.sales.createMany({
                data: trustedProducts.map((item) => ({
                    productId: Number(item.idProduct),
                    orderId: Number(order.idOrder),
                    userId: Number(order.userId),
                    quantity: Number(item.quantity),
                    total: Number(item.price) * Number(item.quantity),
                    status: "pending",
                })),
            });
            await prismaClient_1.prisma?.shipments?.createMany({
                data: (0, order_shipment_service_1.buildShipmentCreateRowsForProductLines)({
                    orderId: Number(order.idOrder),
                    products: trustedProducts,
                    purchaseGroups: newDataPurchase,
                    resolveStoreId: (item) => (0, utils_1.resolveShipmentStoreId)(item, newDataPurchase),
                }),
            });
            const sales = await prismaClient_1.prisma.sales.findMany({
                where: { orderId: Number(order.idOrder) },
                orderBy: { idSale: "asc" },
            });
            const shipments = await prismaClient_1.prisma.shipments.findMany({
                where: { orderId: Number(order.idOrder) },
                orderBy: { idShipment: "asc" },
            });
            if (sales.length > 0 && shipments.length > 0) {
                const groupKeys = (0, order_shipment_service_1.listCheckoutGroupKeysInOrder)(trustedProducts);
                const shipmentIdByGroupKey = new Map();
                groupKeys.forEach((key, idx) => {
                    const shipment = shipments[idx];
                    if (shipment) {
                        shipmentIdByGroupKey.set(key, Number(shipment.idShipment));
                    }
                });
                const fallbackShipmentId = shipments.length === 1 && shipments[0]
                    ? Number(shipments[0].idShipment)
                    : null;
                for (let index = 0; index < sales.length; index++) {
                    const sale = sales[index];
                    const product = trustedProducts[index];
                    if (!sale)
                        continue;
                    const groupKey = product
                        ? (0, order_shipment_service_1.buildCheckoutGroupKey)(product.storeId, product.providerId)
                        : "";
                    const shipmentId = (groupKey ? shipmentIdByGroupKey.get(groupKey) : undefined) ??
                        fallbackShipmentId;
                    if (shipmentId == null)
                        continue;
                    await prismaClient_1.prisma.sales.update({
                        where: { idSale: Number(sale.idSale) },
                        data: { shipmentId },
                    });
                }
            }
            const slcUser = await prismaClient_1.prisma.users.findFirst({
                where: {
                    idUser: Number(userId),
                },
                include: {
                    billing: true,
                },
            });
            if (!slcUser) {
                if (createdOrderId)
                    await (0, order_rollback_util_1.rollbackCreatedOrder)(createdOrderId);
                return res
                    .status(400)
                    .json({ ok: false, message: `Usuario ${userId} no encontrado` });
            }
            const slcAddress = await prismaClient_1.prisma.shipments.findFirst({
                where: {
                    orderId: Number(order.idOrder),
                },
                include: {
                    addresses: true,
                },
            });
            // emitEvent("newOrder", {
            //   idUser: Number(userId),
            //   idShipment: Number(createShipment?.idShipment),
            //   idOrder: Number(order.idOrder),
            //   name: `${slcUser?.name} ${
            //     slcUser?.lastname == null ? "" : slcUser.lastname
            //   }`,
            //   dataUser: [
            //     {
            //       name: slcUser?.name,
            //       lastName: slcUser?.lastname,
            //       email: slcUser?.email,
            //       phone1: slcAddress?.phone1 || 0,
            //       phone2: slcAddress?.phone2 || 0,
            //     },
            //   ],
            //   method_pay: "esperando",
            //   products: dataProduct?.map((item: any) => ({
            //     quantity: Number(item.quantity ?? 1),
            //     description: item.description,
            //     productName: item.name,
            //   })),
            //   totalAmount: totalAmount,
            //   address:
            //     idAddress == 0
            //       ? ""
            //       : [
            //           {
            //             city: slcAddress?.city,
            //             noExt: slcAddress?.noExt,
            //             noInt: slcAddress?.noInt,
            //             state: slcAddress?.state,
            //             street: slcAddress?.street,
            //             cologne: slcAddress?.cologne,
            //             country: "México",
            //           },
            //         ],
            //   statusPay: "pending",
            //   statusShip: "procesando",
            //   requiredFactura:
            //     order.requiredFactura && order.requiredFactura == 1 ? 1 : 0,
            //   createdAt: new Date(),
            //   updatedAt: "",
            //   billing:
            //     slcUser?.billing && slcUser?.billing?.length > 0
            //       ? [
            //           {
            //             userId: Number(slcUser?.billing?.[0]?.userId),
            //             orden: Number(order.idOrder),
            //             email: slcUser.email || "",
            //             correo: slcUser.email || "",
            //             street: slcUser?.billing?.[0]?.street || "",
            //             noExt: slcUser?.billing?.[0]?.noExt || "",
            //             noInt: slcUser?.billing?.[0]?.noInt || "",
            //             cologne: slcUser?.billing?.[0]?.cologne || "",
            //             city: slcUser?.billing?.[0]?.city || "",
            //             state: slcUser?.billing?.[0]?.state || "",
            //             country: "México",
            //             createdAt:
            //               slcUser?.billing?.[0]?.createdAt?.toLocaleString() || "",
            //             idBilling: Number(slcUser?.billing?.[0]?.idBilling),
            //             companyName: slcUser?.billing?.[0]?.companyName || "",
            //             rfc: slcUser?.billing?.[0]?.rfc || "",
            //             cfdi: slcUser?.billing?.[0]?.cfdi || "",
            //             taxRegimen: slcUser?.billing?.[0]?.taxRegimen || "",
            //             methodPay: slcUser?.billing?.[0]?.methodPay,
            //             codePostal: slcUser?.billing?.[0]?.codePostal || "",
            //             observations: slcUser?.billing?.[0]?.observations || "",
            //           },
            //         ]
            //       : [],
            // });
            (0, socket_handler_1.emitEvent)("newOrder", {
                idUser: Number(userId),
                // idShipment: Number(createShipment?.idShipment),
                idOrder: Number(order.idOrder),
                name: `${slcUser?.name} ${slcUser?.lastname == null ? "" : slcUser.lastname}`,
                dataUser: {
                    name: slcUser?.name,
                    lastName: slcUser?.lastname,
                    email: slcUser?.email,
                    phone1: slcAddress?.addresses?.phone1 || 0,
                    phone2: slcAddress?.addresses?.phone2 || 0,
                },
                method_pay: "mercadopago",
                products: dataProduct?.map((item) => ({
                    quantity: Number(item.quantity ?? 1),
                    description: item.description,
                    productName: item.name,
                })),
                totalAmount: amount,
                address: !slcAddress
                    ? ""
                    : {
                        city: slcAddress?.addresses?.city,
                        noExt: slcAddress?.addresses?.noExt,
                        noInt: slcAddress?.addresses?.noInt,
                        state: slcAddress?.addresses?.state,
                        street: slcAddress?.addresses?.street,
                        cologne: slcAddress?.addresses?.cologne,
                        country: "México",
                    },
                statusPay: "pending",
                statusShip: "procesando",
                requiredFactura: order.requiredFactura && order.requiredFactura == 1 ? 1 : 0,
                createdAt: new Date(),
                updatedAt: "",
                billing: slcUser?.billing && slcUser?.billing?.length > 0
                    ? [
                        {
                            userId: Number(slcUser?.billing?.[0]?.userId),
                            orden: Number(order.idOrder),
                            email: slcUser.email || "",
                            correo: slcUser.email || "",
                            street: slcUser?.billing?.[0]?.street || "",
                            noExt: slcUser?.billing?.[0]?.noExt || "",
                            noInt: slcUser?.billing?.[0]?.noInt || "",
                            cologne: slcUser?.billing?.[0]?.cologne || "",
                            city: slcUser?.billing?.[0]?.city || "",
                            state: slcUser?.billing?.[0]?.state || "",
                            country: "México",
                            createdAt: slcUser?.billing?.[0]?.createdAt?.toLocaleString() || "",
                            idBilling: Number(slcUser?.billing?.[0]?.idBilling),
                            companyName: slcUser?.billing?.[0]?.companyName || "",
                            rfc: slcUser?.billing?.[0]?.rfc || "",
                            cfdi: slcUser?.billing?.[0]?.cfdi || "",
                            taxRegimen: slcUser?.billing?.[0]?.taxRegimen || "",
                            methodPay: slcUser?.billing?.[0]?.methodPay,
                            codePostal: slcUser?.billing?.[0]?.codePostal || "",
                            observations: slcUser?.billing?.[0]?.observations || "",
                        },
                    ]
                    : [],
            });
            return res.status(200).json({
                data: response,
            });
        }
        if (createdOrderId)
            await (0, order_rollback_util_1.rollbackCreatedOrder)(createdOrderId);
        return res.status(502).json({
            ok: false,
            message: "MercadoPago no devolvió una preferencia de pago válida",
        });
    }
    catch (error) {
        if (createdOrderId)
            await (0, order_rollback_util_1.rollbackCreatedOrder)(createdOrderId);
        return res.status(500).json({
            ok: false,
            message: "Error interno del servidor",
            error: error.message,
        });
    }
};
exports.preferencePago = preferencePago;
const webHookMP = async (req, res) => {
    try {
        await (0, mercadopagoWebhook_service_1.handleMercadoPagoWebhookRequest)(req);
        return res.sendStatus(200);
    }
    catch (error) {
        console.warn("[webhook] MercadoPago error no fatal", error);
        return res.sendStatus(200);
    }
};
exports.webHookMP = webHookMP;
const getPaymentById = async (req, res) => {
    try {
        const { idUser, paymentId, preferenceId } = req.body;
        if (!idUser || !paymentId || !preferenceId) {
            return res
                .status(400)
                .json({ ok: false, message: "Faltan campos por enviar" });
        }
        //Buscar si la preferenceId corresponde al usuario
        const slcPreference = await prismaClient_1.prisma.order.findFirst({
            where: {
                userId: Number(idUser),
                idPreferenceMP: preferenceId.toString(),
            },
        });
        if (!slcPreference) {
            return res
                .status(400)
                .json({ ok: false, message: "Preferencia no encontrada" });
        }
        const payment = new mercadopago_1.Payment(mercadopago_2.sdkMp);
        const respPayment = await payment.get({ id: paymentId.toString() });
        if (!respPayment) {
            return res.status(400).json({ ok: false, message: "Pago no encontrado" });
        }
        let syncResult = null;
        if ((0, paymentWebhook_service_1.isMercadoPagoWebhookActionable)(respPayment.status)) {
            try {
                syncResult = await (0, mercadopagoWebhook_service_1.syncMercadoPagoPaymentById)(paymentId.toString());
            }
            catch (error) {
                console.warn("[mercadopago] Error al sincronizar pago en retorno", {
                    paymentId,
                    error,
                });
            }
        }
        return res.status(200).json({
            ok: true,
            data: {
                data: respPayment,
                sync: syncResult,
            },
        });
    }
    catch (error) {
        return res.status(500).json({
            ok: false,
            message: "Error interno del servidor",
            error: error.message,
        });
    }
};
exports.getPaymentById = getPaymentById;
/** Redirección inmediata a /estatusMP en el cliente (sin HTML intermedio). */
const checkoutReturnRedirect = (req, res) => {
    const queryString = new URLSearchParams(req.query).toString();
    return res.redirect(302, (0, mercadopago_helpers_1.buildMercadoPagoClientReturnUrl)(queryString));
};
exports.checkoutReturnRedirect = checkoutReturnRedirect;
const getPaymentInstallments = async (req, res) => {
    try {
        const { amount } = req.query;
        if (!amount) {
            return res.status(400).json({ ok: false, message: "Falta el monto" });
        }
        // Usaremos "visa" como estándar para consultar las cuotas generales
        // de la cuenta, ya que MP suele configurarlas globalmente para las tarjetas de crédito.
        const response = await axios_1.default.get(`https://api.mercadopago.com/v1/payment_methods/installments?public_key=${process.env.MP_PUBLIC_KEY}&amount=${amount}&payment_method_id=visa`, {
            headers: {
                "Content-Type": "application/json",
            },
        });
        if (response.status === 200) {
            // Retornamos directamente el primer elemento, que contiene el array `payer_costs`
            const data = response.data && response.data.length > 0 ? response.data[0] : null;
            return res.status(200).json({ ok: true, data });
        }
        else {
            return res.status(500).json({
                ok: false,
                message: "Error al consultar meses sin intereses",
                error: response.data,
            });
        }
    }
    catch (error) {
        return res.status(500).json({
            ok: false,
            message: "Error al consultar meses sin intereses",
            error: error.message,
        });
    }
};
exports.getPaymentInstallments = getPaymentInstallments;
//# sourceMappingURL=mercadopago.controller.js.map