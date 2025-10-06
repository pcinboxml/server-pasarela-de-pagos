"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.paymentInSucursal = exports.paymentWithCard = exports.getCardByUser = exports.saveCard = exports.weebHook = exports.getOrderCash = exports.createOrderCash = void 0;
const stripe_1 = __importDefault(require("./../config/stripe"));
const prismaClient_1 = require("./../db/prismaClient");
const luxon_1 = require("luxon");
const dotenv_1 = __importDefault(require("dotenv"));
dotenv_1.default.config({ path: ".env.prod" });
const fechaLocal = luxon_1.DateTime.now().setZone("America/Mexico_City");
const createOrderCash = async (req, res) => {
    try {
        const { totalAmount, userId, shipping_method, dataProduct } = req.body;
        // 1. Validar datos obligatorios
        if (!totalAmount || !userId || !shipping_method || !dataProduct) {
            return res.status(400).json({
                ok: false,
                message: "Faltan campos por enviar en el body",
            });
        }
        // 2. Verificar que el usuario exista
        const slcUser = await prismaClient_1.prisma.users.findFirst({
            where: { idUser: Number(userId) },
        });
        if (!slcUser) {
            return res.status(404).json({
                ok: false,
                message: "Usuario no encontrado",
            });
        }
        // 3. Crear método de pago con Stripe
        const paymentMethod = await stripe_1.default.paymentMethods.create({
            type: "oxxo",
            billing_details: {
                name: `${slcUser.name} ${slcUser.lastname == null || slcUser.lastname == ""
                    ? ` ${slcUser.email}`
                    : slcUser.lastname}`,
                email: slcUser.email,
            },
        });
        // 4. Crear PaymentIntent con Stripe
        const paymentIntent = await stripe_1.default.paymentIntents.create({
            amount: Math.round(totalAmount * 100), // en centavos
            currency: "mxn",
            payment_method: paymentMethod.id,
            payment_method_types: ["oxxo"],
            payment_method_options: {
                oxxo: {
                    expires_after_days: 2,
                },
            },
            confirm: true,
            metadata: {
                user_id: slcUser.idUser.toString(),
                created_from: "api",
            },
        });
        // 5. Solo si todo lo anterior fue exitoso, crear la orden en DB
        const order = await prismaClient_1.prisma.order.create({
            data: {
                createdAt: fechaLocal.toISO(),
                status: "payment_pending",
                pay_method: "oxxo",
                shipping_method: shipping_method,
                totalAmount,
                userId,
                stripePaymentIntentId: paymentIntent.id,
                oxxo_reference: paymentIntent.next_action?.oxxo_display_details?.number?.toString(),
            },
        });
        await prismaClient_1.prisma.sales.createMany({
            data: dataProduct.map((item) => ({
                productId: Number(item.idProduct),
                orderId: Number(order.idOrder),
                userId: Number(order.userId),
                quantity: Number(item.quantity),
                total: Number(item.price) * Number(item.quantity) * 1.16,
                status: "pending",
            })),
        });
        // 6. Devolver respuesta exitosa
        return res.status(200).json({
            ok: true,
            message: "Orden creada y pago iniciado con éxito",
            data: {
                orderId: Number(order.idOrder),
                payment_intent_id: paymentIntent.id,
                client_secret: paymentIntent.client_secret,
                next_action: paymentIntent.next_action,
            },
        });
    }
    catch (error) {
        console.error("Error en createOrder:", error);
        return res.status(500).json({
            ok: false,
            message: "Error interno del servidor",
            error: error.message || "Ocurrió un error inesperado",
        });
    }
};
exports.createOrderCash = createOrderCash;
const getOrderCash = async (req, res) => {
    try {
        const { idOrder, idUser } = req.body;
        if (!idOrder || !idUser) {
            return res.status(400).json({
                ok: false,
                message: "Faltan campos por agregar",
            });
        }
        const slcOrder = await prismaClient_1.prisma.order.findFirst({
            where: {
                userId: Number(idUser),
                idOrder: idOrder,
            },
        });
        if (!slcOrder) {
            return res.status(400).json({
                ok: false,
                message: "Orden no encontrada",
            });
        }
        const paymentIntent = await stripe_1.default.paymentIntents.retrieve(slcOrder.stripePaymentIntentId || "");
        if (paymentIntent) {
            return res.status(200).json({
                ok: true,
                message: "ok!",
                data: {
                    data: {
                        idOrder: idOrder,
                        number: slcOrder.oxxo_reference,
                        ...paymentIntent,
                    },
                },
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
exports.getOrderCash = getOrderCash;
const weebHook = async (req, res) => {
    try {
        const sig = req.headers["stripe-signature"];
        let event;
        try {
            event = stripe_1.default.webhooks.constructEvent(req.body, sig || "", process.env.STRIPE_WEBHOOK_SECRET || "");
        }
        catch (err) {
            return res.status(400).send(`Webhook Error: ${err.message}`);
        }
        //Manejar eventos relevantes
        if (event.type === "payment_intent.succeeded") {
            const paymentIntent = event.data.object;
            const stripePaymentIntentId = paymentIntent.id;
            if (stripePaymentIntentId) {
                let slcOrder = await prismaClient_1.prisma.order.findFirst({
                    where: {
                        stripePaymentIntentId: stripePaymentIntentId,
                    },
                });
                if (!slcOrder) {
                    return res
                        .status(400)
                        .json({ ok: false, message: "orden no encontrada" });
                }
                const slcSales = await prismaClient_1.prisma.sales.findMany({
                    where: {
                        orderId: slcOrder.idOrder,
                    },
                });
                if (!slcSales) {
                    return res.status(400).json({
                        ok: false,
                        message: `Ventas no encontradas mediante el idOrder ${slcOrder.idOrder}`,
                    });
                }
                const updateOrder = await prismaClient_1.prisma.order.update({
                    data: {
                        status: "paid",
                    },
                    where: {
                        idOrder: slcOrder.idOrder,
                        stripePaymentIntentId: stripePaymentIntentId,
                    },
                });
                if (updateOrder.status == "paid") {
                    await prismaClient_1.prisma.sales.updateMany({
                        data: {
                            status: "paid",
                        },
                        where: {
                            userId: Number(slcOrder.userId),
                            orderId: { in: slcSales.map((sale) => Number(sale.orderId)) },
                            idSale: {
                                in: slcSales.map((sale) => Number(sale.idSale)),
                            },
                        },
                    });
                }
                else {
                    await prismaClient_1.prisma.sales.updateMany({
                        data: {
                            status: updateOrder.status == "cancelled"
                                ? "cancelled"
                                : updateOrder.status == "pending"
                                    ? "pending"
                                    : updateOrder.status == "rejected"
                                        ? "failed"
                                        : "failed",
                        },
                        where: {
                            userId: Number(slcOrder.userId),
                            orderId: { in: slcSales.map((sale) => Number(sale.orderId)) },
                            idSale: {
                                in: slcSales.map((sale) => Number(sale.idSale)),
                            },
                        },
                    });
                }
            }
        }
        else if (event.type === "payment_intent.payment_failed") {
            console.log("❌ Payment failed.");
        }
        return res.status(200).json({ ok: true, message: "Pagado" });
    }
    catch (error) {
        return res.status(500).json({
            ok: false,
            message: "Error interno del servidor",
            error: error.message,
        });
    }
};
exports.weebHook = weebHook;
const saveCard = async (req, res) => {
    try {
        const { userId, paymentMethodId } = req.body;
        if (!userId || !paymentMethodId) {
            return res
                .status(400)
                .json({ ok: false, message: "Faltan userId o paymentMethodId" });
        }
        const slcUser = await prismaClient_1.prisma.users.findFirst({
            where: { idUser: Number(userId) },
        });
        if (!slcUser) {
            return res
                .status(400)
                .json({ ok: false, message: "Usuario no encontrado" });
        }
        // 1) Obtener o crear customer en Stripe
        let customerId = slcUser.customerId;
        if (!customerId) {
            const customer = await stripe_1.default.customers.create({
                name: `${slcUser.name} ${slcUser.lastname ?? ""}`.trim(),
                email: slcUser.email,
            });
            customerId = customer.id;
            // Guardar customerId en tu BD
            await prismaClient_1.prisma.users.update({
                where: { idUser: Number(userId) },
                data: { customerId },
            });
        }
        const pm = await stripe_1.default.paymentMethods.retrieve(paymentMethodId);
        if (pm.customer && pm.customer !== customerId) {
            // Caso inusual: el PaymentMethod está ligado a otro customer
            return res.status(400).json({
                ok: false,
                message: "El método de pago ya está asociado a otro cliente en Stripe.",
            });
        }
        // 3) Si no está adjunto, adjuntarlo
        if (!pm.customer) {
            await stripe_1.default.paymentMethods.attach(paymentMethodId, {
                customer: customerId,
            });
        }
        // 4) Opcional: establecer como método por defecto para facturación
        // await stripe.customers.update(customerId, { invoice_settings: { default_payment_method: paymentMethodId }});
        // 5) Recuperar nuevamente el pm (o usar el retrieved pm combinado) para datos no sensibles
        const paymentMethod = await stripe_1.default.paymentMethods.retrieve(paymentMethodId);
        const last4 = paymentMethod.card?.last4 ?? null;
        const brand = paymentMethod.card?.brand ?? null;
        const exp_month = paymentMethod.card?.exp_month ?? null;
        const exp_year = paymentMethod.card?.exp_year ?? null;
        const isExistCard = await prismaClient_1.prisma.cards.findFirst({
            where: {
                userId: Number(userId),
                lastFourDigits: last4,
            },
        });
        if (isExistCard) {
            return res.status(400).json({
                ok: false,
                message: `Ya existe una tarjeta registrada con los ultimos digitos de ${last4}`,
            });
        }
        // 6) Guardar en tu BD SOLO datos no sensibles
        await prismaClient_1.prisma.cards.create({
            data: {
                cardId: paymentMethodId,
                userId: Number(userId),
                lastFourDigits: last4 ?? "",
                brand: brand ?? "",
                expirationMonth: exp_month ? exp_month : null,
                expirationYear: exp_year ? exp_year : null,
            },
        });
        const getAllCardByUser = await prismaClient_1.prisma.cards.findMany({
            where: {
                userId: Number(userId),
            },
        });
        return res.status(200).json({
            ok: true,
            message: "Tarjeta guardada correctamente",
            data: {
                data: getAllCardByUser.map((cUser) => ({
                    ...cUser,
                    idRegisterCard: Number(cUser.idRegisterCard),
                    userId: Number(cUser.userId),
                })),
            },
        });
    }
    catch (error) {
        if (error?.raw?.message) {
            return res.status(400).json({ ok: false, message: error.raw.message });
        }
        return res.status(500).json({
            ok: false,
            message: "Error interno del servidor",
            error: error.message,
        });
    }
};
exports.saveCard = saveCard;
const getCardByUser = async (req, res) => {
    try {
        const { userId } = req.body;
        if (!userId) {
            return res
                .status(400)
                .json({ ok: false, message: "Faltan campos por enviar en el body" });
        }
        const getAllCardByUser = await prismaClient_1.prisma.cards.findMany({
            where: {
                userId: Number(userId),
            },
        });
        return res.status(200).json({
            ok: true,
            message: "OK!",
            data: {
                data: getAllCardByUser.map((cUser) => ({
                    ...cUser,
                    idRegisterCard: Number(cUser.idRegisterCard),
                    userId: Number(cUser.userId),
                })),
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
exports.getCardByUser = getCardByUser;
const paymentWithCard = async (req, res) => {
    try {
        const { userId, paymentMethodId, amount, currency = "mxn" } = req.body;
        const user = await prismaClient_1.prisma.users.findUnique({
            where: { idUser: Number(userId) },
        });
        if (!user || !user.customerId) {
            return res.status(404).json({
                ok: false,
                message: "Usuario no encontrado o sin customerId de Stripe",
            });
        }
        // 2. Crear orden en la base de datos (status: 'pending')
        const order = await prismaClient_1.prisma.order.create({
            data: {
                userId: user.idUser,
                totalAmount: amount,
                status: "payment_pending",
                pay_method: "tarjeta_de_debito",
                createdAt: new Date(),
            },
        });
        // 3. Crear PaymentIntent con la tarjeta guardada
        const paymentIntent = await stripe_1.default.paymentIntents.create({
            amount: amount, // en centavos (ej. 10000 = $100.00)
            currency,
            customer: user.customerId,
            payment_method: paymentMethodId,
            off_session: true,
            confirm: true,
            metadata: {
                orderId: order.idOrder.toString(),
                userId: user.idUser.toString(),
            },
        });
        if (paymentIntent.status === "succeeded") {
            // 4. Si el pago fue exitoso, actualizar la orden a "paid"
            await prismaClient_1.prisma.order.update({
                where: { idOrder: order.idOrder },
                data: {
                    status: "paid",
                    stripePaymentIntentId: paymentIntent.id,
                    createdAt: new Date(),
                },
            });
        }
        else if (paymentIntent.status === "requires_action") {
            // Se requiere acción adicional del usuario (como 3D Secure)
            await prismaClient_1.prisma.order.update({
                where: { idOrder: order.idOrder },
                data: {
                    status: "charged_back",
                    stripePaymentIntentId: paymentIntent.id,
                    createdAt: new Date(),
                },
            });
        }
        else {
            await prismaClient_1.prisma.order.update({
                where: { idOrder: order.idOrder },
                data: {
                    status: "rejected",
                    stripePaymentIntentId: paymentIntent.id,
                    createdAt: new Date(),
                },
            });
        }
        return res.status(paymentIntent.status === "succeeded" ? 200 : 400).json({
            ok: true,
            message: paymentIntent.status === "succeeded"
                ? "Pago realizado correctamente"
                : "Error al hacer el pago, intentelo de nuevo",
            data: {
                orderId: Number(order.idOrder),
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
exports.paymentWithCard = paymentWithCard;
const paymentInSucursal = async (req, res) => {
    try {
        const { userId, amount, dataCart, methodPay } = req.body;
        const slcUser = await prismaClient_1.prisma.users.findUnique({
            where: { idUser: Number(userId) },
        });
        if (!slcUser) {
            return res.status(404).json({
                ok: false,
                message: "Usuario no encontrado o sin customerId de Stripe",
            });
        }
        const order = await prismaClient_1.prisma.order.create({
            data: {
                userId: slcUser.idUser,
                totalAmount: amount,
                status: "payment_pending",
                pay_method: methodPay == "efectivo_al_recoger"
                    ? "efectivo_sucursal"
                    : "tarjeta_sucursal",
                createdAt: new Date(),
            },
        });
        if (order) {
            await prismaClient_1.prisma.sales.createMany({
                data: dataCart.map((product) => ({
                    userId: Number(slcUser.idUser),
                    productId: Number(product.idProduct),
                    orderId: Number(order.idOrder),
                    quantity: Number(product.quantity),
                    total: amount,
                    status: "pending",
                })),
            });
            const slcCart = await prismaClient_1.prisma.carts.findFirst({
                where: {
                    userId: Number(userId),
                },
            });
            if (!slcCart) {
                return res
                    .status(400)
                    .json({ ok: false, message: "Carrito no encontrado" });
            }
            await prismaClient_1.prisma.cart_items.updateMany({
                where: {
                    carId: slcCart.idCart,
                    productId: {
                        in: dataCart.map((item) => Number(item.idProduct)),
                    },
                },
                data: {
                    active: 0,
                    quantity: 0,
                },
            });
            return res.status(200).json({
                ok: true,
                message: "OK!",
                data: {
                    orderId: Number(order.idOrder),
                },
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
exports.paymentInSucursal = paymentInSucursal;
//# sourceMappingURL=stripe.controller.js.map