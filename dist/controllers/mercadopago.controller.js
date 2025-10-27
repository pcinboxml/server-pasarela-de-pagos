"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.webhook = exports.payMP = void 0;
const mercadopago_1 = require("mercadopago");
const mercadopago_2 = require("mercadopago");
const prismaClient_1 = require("../db/prismaClient");
const dotenv_1 = __importDefault(require("dotenv"));
const luxon_1 = require("luxon");
const socket_handler_1 = require("./../socket/socket.handler");
dotenv_1.default.config({ path: ".env.prod" });
const fechaLocal = luxon_1.DateTime.now().setZone("America/Mexico_City");
const payMP = async (req, res) => {
    const { dataProduct, userId, totalAmount, shipping_method, idAddress } = req.body;
    try {
        if (!dataProduct || !userId || !totalAmount) {
            return res.status(400).json({
                ok: false,
                message: "Faltan campos por enviar en el body",
            });
        }
        const slcUser = await prismaClient_1.prisma.users.findFirst({
            where: { idUser: Number(userId) },
        });
        if (!slcUser) {
            return res.status(404).json({
                ok: false,
                message: "Usuario no encontrado",
            });
        }
        const order = await prismaClient_1.prisma.order.create({
            data: {
                createdAt: fechaLocal.toISO(),
                status: "payment_pending",
                pay_method: "mercadopago",
                shipping_method: shipping_method,
                totalAmount: totalAmount,
                userId,
            },
        });
        if (order) {
            await prismaClient_1.prisma.sales.createMany({
                data: dataProduct.map((item) => ({
                    productId: Number(item.idProduct),
                    orderId: Number(order.idOrder),
                    userId: Number(order.userId),
                    quantity: Number(item.quantity),
                    total: Number(item.price) * Number(item.quantity),
                    status: "pending",
                })),
            });
            const createShipment = await prismaClient_1.prisma.shipments.create({
                data: {
                    orderId: Number(order.idOrder),
                    status: "procesando",
                    createdAt: new Date(),
                    addressId: idAddress == 0 ? null : Number(idAddress),
                },
            });
            const preference = {
                items: dataProduct.map((item) => ({
                    id: Number(item.idProduct),
                    title: item.name,
                    unit_price: Number(item.price),
                    quantity: Number(item.quantity),
                })),
                metadata: {
                    userId: userId,
                    totalAmount: totalAmount,
                    shipping_method: shipping_method,
                    idOrder: order.idOrder,
                },
                back_urls: {
                    success: `https://server-pasarela-de-pagos-2e4098db43ab.herokuapp.com/api/v1/views/successMP?idOrder=${order.idOrder}&date=${encodeURIComponent(new Date().toISOString())}&totalAmount=${totalAmount}`,
                },
                auto_return: "approved",
                notification_url: "https://server-pasarela-de-pagos-2e4098db43ab.herokuapp.com/api/v1/mercadopago/webhook",
            };
            const pre = new mercadopago_1.Preference({
                accessToken: process.env.MERCADOPAGO_ACCESS_TOKEN || "",
            });
            const response = await pre.create({
                body: preference,
            });
            const slcAddress = await prismaClient_1.prisma.shipments.findFirst({
                where: {
                    orderId: Number(order.idOrder),
                },
                include: {
                    addresses: true,
                },
            });
            (0, socket_handler_1.emitEvent)("newOrder", {
                idUser: Number(order.userId),
                idShipment: Number(createShipment?.idShipment),
                idOrder: Number(order.idOrder),
                name: `${slcUser?.name} ${slcUser?.lastname == null ? "" : slcUser.lastname}`,
                method_pay: "mercadopago",
                products: dataProduct?.map((item) => ({
                    quantity: Number(item.quantity ?? 1),
                    description: item.description,
                    productName: item.name,
                })),
                totalAmount: totalAmount,
                address: idAddress == 0
                    ? ""
                    : [
                        {
                            city: slcAddress?.addresses?.city,
                            noExt: slcAddress?.addresses?.noExt,
                            noInt: slcAddress?.addresses?.noInt,
                            state: slcAddress?.addresses?.state,
                            street: slcAddress?.addresses?.street,
                            cologne: slcAddress?.addresses?.cologne,
                            country: "México",
                        },
                    ],
                statusPay: "payment_pending",
                statusShip: "procesando",
            });
            return res.status(200).json({
                ok: true,
                message: "OK!",
                id: response.id,
                init_point: response.init_point,
                sandbox_init_point: response.sandbox_init_point,
            });
        }
    }
    catch (error) {
        return res.status(500).json({
            ok: false,
            message: "Error interno del servidor",
            error: error.message,
        });
    }
};
exports.payMP = payMP;
const webhook = async (req, res) => {
    try {
        const { type, data } = req.body;
        const topic = type || req.query.topic;
        if (topic === "payment") {
            const paymentId = data?.id || req.query.id;
            const payment = new mercadopago_2.Payment({
                accessToken: process.env.MERCADOPAGO_ACCESS_TOKEN || "",
            });
            const paymentInfo = await payment.get({ id: paymentId });
            if (paymentInfo) {
                // console.log("Payment, status", paymentInfo.status); //approved, pending, rejected, cancelled, refunded, charged_back
                const order = await prismaClient_1.prisma.order.update({
                    data: {
                        status: paymentInfo.status == "approved"
                            ? "paid"
                            : paymentInfo.status == "pending"
                                ? "payment_pending"
                                : paymentInfo.status == "rejected"
                                    ? "rejected"
                                    : paymentInfo.status == "cancelled"
                                        ? "cancelled"
                                        : paymentInfo.status == "refunded"
                                            ? "refunded"
                                            : paymentInfo.status == "charged_back"
                                                ? "charged_back"
                                                : "charged_back",
                        updatedAt: fechaLocal.toISO(),
                    },
                    where: {
                        userId: Number(paymentInfo.metadata.userId),
                        idOrder: Number(paymentInfo.metadata.idOrder),
                    },
                });
                if (order) {
                    const slcSales = await prismaClient_1.prisma.sales.findMany({
                        where: {
                            orderId: Number(paymentInfo.metadata.idOrder),
                            userId: Number(paymentInfo.metadata.userId),
                        },
                    });
                    if (slcSales) {
                        await prismaClient_1.prisma.sales.updateMany({
                            data: {
                                status: paymentInfo.status == "approved"
                                    ? "paid"
                                    : paymentInfo.status == "pending"
                                        ? "pending"
                                        : paymentInfo.status == "rejected"
                                            ? "failed"
                                            : paymentInfo.status == "cancelled"
                                                ? "cancelled"
                                                : paymentInfo.status == "refunded"
                                                    ? "failed"
                                                    : paymentInfo.status == "charged_back"
                                                        ? "failed"
                                                        : "failed",
                            },
                            where: {
                                orderId: Number(paymentInfo.metadata.idOrder),
                                userId: Number(paymentInfo.metadata.userId),
                                idSale: { in: slcSales.map((s) => Number(s.idSale)) },
                            },
                        });
                        if (paymentInfo.status != "approved") {
                            const slcShipment = await prismaClient_1.prisma.shipments.findMany({
                                where: {
                                    orderId: Number(paymentInfo.metadata.idOrder),
                                },
                            });
                            await prismaClient_1.prisma.shipments.updateMany({
                                data: {
                                    status: "cancelado",
                                    createdAt: new Date(),
                                },
                                where: {
                                    idShipment: {
                                        in: slcShipment.map((s) => Number(s.idShipment)),
                                    },
                                    orderId: Number(paymentInfo.metadata.idOrder),
                                },
                            });
                        }
                        (0, socket_handler_1.emitEvent)("paidMP", {
                            idOrder: Number(paymentInfo.metadata.idOrder),
                            idUser: Number(paymentInfo.metadata.userId),
                            status: paymentInfo.status == "approved"
                                ? "paid"
                                : paymentInfo.status == "pending"
                                    ? "payment_pending"
                                    : paymentInfo.status == "rejected"
                                        ? "rejected"
                                        : paymentInfo.status == "cancelled"
                                            ? "cancelled"
                                            : paymentInfo.status == "refunded"
                                                ? "refunded"
                                                : paymentInfo.status == "charged_back"
                                                    ? "charged_back"
                                                    : "charged_back",
                        });
                    }
                }
            }
        }
        else if (topic === "merchant_order") {
            const orderId = data?.id || req.query.id;
            const merchantOrder = new mercadopago_2.MerchantOrder({
                accessToken: process.env.MERCADOPAGO_ACCESS_TOKEN || "",
            });
            const orderInfo = await merchantOrder.get({ merchantOrderId: orderId });
            const order = orderInfo;
            const externalRef = orderInfo.external_reference;
            if (order.status === "closed") {
                // ✅ Buscar pagos aprobados dentro de la orden
                const approvedPayments = order.payments.filter((p) => p.status === "approved");
                if (approvedPayments.length > 0) {
                    /// console.log("✅ La orden se cerró con pago aprobado");
                    // -> Éxito: marcar tu pedido como pagado
                    const slcOrder = await prismaClient_1.prisma.order.findFirst({
                        where: {
                            idOrder: Number(externalRef),
                        },
                    });
                    if (slcOrder) {
                        await prismaClient_1.prisma.order.update({
                            where: {
                                idOrder: Number(externalRef),
                            },
                            data: {
                                status: "paid",
                                updatedAt: new Date(),
                            },
                        });
                        const slcSales = await prismaClient_1.prisma.sales.findMany({
                            where: {
                                orderId: Number(externalRef),
                                userId: Number(slcOrder.userId),
                            },
                        });
                        if (slcSales) {
                            await prismaClient_1.prisma.sales.updateMany({
                                data: {
                                    status: "paid",
                                },
                                where: {
                                    userId: Number(slcOrder.userId),
                                    orderId: Number(externalRef),
                                    idSale: { in: slcSales.map((s) => Number(s.idSale)) },
                                },
                            });
                        }
                        (0, socket_handler_1.emitEvent)("paidMP", {
                            idOrder: Number(externalRef),
                            idUser: Number(slcOrder.userId),
                            status: "paid",
                        });
                    }
                }
                else {
                    // console.log("❌ La orden se cerró sin pagos aprobados");
                    const slcOrder = await prismaClient_1.prisma.order.findFirst({
                        where: {
                            idOrder: Number(externalRef),
                        },
                    });
                    if (slcOrder) {
                        await prismaClient_1.prisma.order.update({
                            where: {
                                idOrder: Number(externalRef),
                            },
                            data: {
                                status: "rejected",
                                updatedAt: new Date(),
                            },
                        });
                        const slcSales = await prismaClient_1.prisma.sales.findMany({
                            where: {
                                orderId: Number(externalRef),
                                userId: Number(slcOrder.userId),
                            },
                        });
                        if (slcSales) {
                            await prismaClient_1.prisma.sales.updateMany({
                                data: {
                                    status: "failed",
                                },
                                where: {
                                    userId: Number(slcOrder.userId),
                                    orderId: Number(externalRef),
                                    idSale: { in: slcSales.map((s) => Number(s.idSale)) },
                                },
                            });
                            const slcShipment = await prismaClient_1.prisma.shipments.findMany({
                                where: {
                                    orderId: Number(externalRef),
                                },
                            });
                            await prismaClient_1.prisma.shipments.updateMany({
                                data: {
                                    status: "cancelado",
                                    createdAt: new Date(),
                                },
                                where: {
                                    idShipment: {
                                        in: slcShipment.map((s) => Number(s.idShipment)),
                                    },
                                    orderId: Number(externalRef),
                                },
                            });
                        }
                        (0, socket_handler_1.emitEvent)("paidMP", {
                            idOrder: Number(externalRef),
                            idUser: Number(slcOrder.userId),
                            status: "rejected",
                        });
                    }
                }
            }
            else if (order.status === "opened") {
                // console.log("⏳ La orden sigue abierta, esperando pago"); //Esperando el pago
            }
        }
        // res.sendStatus(200);
    }
    catch (error) {
        console.log("❌ Error en webhook:", error);
        // res.sendStatus(500);
    }
};
exports.webhook = webhook;
//# sourceMappingURL=mercadopago.controller.js.map