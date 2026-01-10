"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.removeCardByUser = exports.updateStatusPayByOrden = exports.updateStatusShipByOrden = exports.cancelledCompra = exports.paymentInSucursal = exports.paymentWithCard = exports.getCardByUser = exports.saveCard = exports.weebHook = exports.getOrderCash = exports.createOrderCash = void 0;
const stripe_1 = __importDefault(require("./../config/stripe"));
const prismaClient_1 = require("./../db/prismaClient");
const luxon_1 = require("luxon");
const dotenv_1 = __importDefault(require("dotenv"));
const utils_1 = require("./../services/utils");
const sales_query_1 = require("./../query/sales.query");
const utils_2 = require("./../services/utils");
const socket_handler_1 = require("./../socket/socket.handler");
dotenv_1.default.config({ path: ".env.prod" });
const fechaLocal = luxon_1.DateTime.now().setZone("America/Mexico_City");
const createOrderCash = async (req, res) => {
    try {
        const { totalAmount, userId, shipping_method, dataProduct, idAddress, requiredFactura, } = req.body;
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
                paidAtOxxo: 0,
                oxxo_reference: paymentIntent.next_action?.oxxo_display_details?.number?.toString(),
                requiredFactura: requiredFactura == true ? 1 : 0,
            },
        });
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
        const slcCart = await prismaClient_1.prisma.carts.findFirst({
            where: {
                userId: Number(userId),
            },
        });
        await prismaClient_1.prisma.cart_items.updateMany({
            where: {
                carId: slcCart.idCart,
                productId: {
                    in: dataProduct.map((item) => Number(item.idProduct)),
                },
            },
            data: {
                active: 0,
                quantity: 0,
            },
        });
        const createShipement = await prismaClient_1.prisma.shipments.create({
            data: {
                orderId: Number(order.idOrder),
                status: "procesando",
                createdAt: new Date(),
                addressId: idAddress != 0 ? Number(idAddress) : null,
            },
        });
        const slcAddress = await prismaClient_1.prisma.addresses.findFirst({
            where: {
                userId: userId,
                idAddress: idAddress,
            },
        });
        (0, socket_handler_1.emitEvent)("newOrder", {
            idUser: Number(userId),
            idShipment: Number(createShipement.idShipment),
            idOrder: Number(order.idOrder),
            name: `${slcUser.name} ${slcUser.lastname == null ? "" : slcUser.lastname}`,
            method_pay: "oxxo",
            products: dataProduct.map((item) => ({
                quantity: Number(item.quantity),
                description: item.description,
                productName: item.name,
            })),
            totalAmount: totalAmount,
            address: idAddress == 0
                ? ""
                : [
                    {
                        city: slcAddress?.city,
                        noExt: slcAddress?.noExt,
                        noInt: slcAddress?.noInt,
                        state: slcAddress?.state,
                        street: slcAddress?.street,
                        cologne: slcAddress?.cologne,
                        country: "México",
                    },
                ],
            statusPay: "pending",
            statusShip: "procesando",
            requiredFactura: requiredFactura == true ? 1 : 0,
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
                if (slcOrder.paidAtOxxo == 1) {
                    return res.status(400).json({
                        ok: false,
                        message: "La orden " + slcOrder.idOrder + " ya fue pagada",
                    });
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
                        paidAtOxxo: 1,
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
                    await Promise.all(slcSales.map((sale) => prismaClient_1.prisma.products.update({
                        where: {
                            idProduct: Number(sale.productId),
                            stock: {
                                gte: Number(sale.quantity),
                            },
                        },
                        data: {
                            stock: {
                                decrement: Number(sale.quantity),
                            },
                        },
                    })));
                    (0, socket_handler_1.emitEvent)("paidOxxo", {
                        idOrder: Number(slcOrder.idOrder),
                        idUser: Number(slcOrder.userId),
                        status: "paid",
                    });
                    return res.status(200).json({ ok: true, message: "Pagado" });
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
                    (0, socket_handler_1.emitEvent)("paidOxxo", {
                        idOrder: Number(updateOrder.idOrder),
                        idUser: Number(updateOrder.userId),
                        status: updateOrder.status,
                    });
                    return res.status(400).json({ ok: true, message: "Error al pagar" });
                }
            }
        }
        else if (event.type === "payment_intent.payment_failed") {
            const paymentIntent = event.data.object;
            const stripePaymentIntentId = paymentIntent.id;
            const errorPayment = paymentIntent.last_payment_error;
            const slcUser = await prismaClient_1.prisma.order.findFirst({
                where: {
                    stripePaymentIntentId: stripePaymentIntentId,
                },
                include: {
                    users: true,
                },
            });
            if (!slcUser) {
                return res.status(400).json({
                    ok: false,
                    message: "Usuario no encontrado",
                });
            }
            (0, utils_2.sendEmail)("Error en el pago", `El usuario ${slcUser.users.email} no pudo realizar el pago de la orden ${slcUser.idOrder}.
        Error: ${errorPayment}
        `);
        }
        else if (event.type === "payment_intent.canceled") {
            const paymentIntent = event.data.object;
            const stripePaymentIntentId = paymentIntent.id;
            const slcUser = await prismaClient_1.prisma.order.findFirst({
                where: {
                    stripePaymentIntentId: stripePaymentIntentId,
                },
                include: {
                    users: true,
                },
            });
            if (!slcUser) {
                return res.status(400).json({
                    ok: false,
                    message: "Usuario no encontrado",
                });
            }
            if (paymentIntent.cancellation_reason === "expired") {
                (0, utils_2.sendEmail)("Error en el pago", `El código ${slcUser.oxxo_reference} del usuario ${slcUser.users.email} ya expiró`);
                return;
            }
            else {
                (0, utils_2.sendEmail)("Pago cancelado", `El pago fue cancelado por la razon: ${paymentIntent.cancellation_reason}`);
                return;
            }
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
        if (customerId == "" || customerId == null) {
            const customer = await stripe_1.default.customers.create({
                name: `${slcUser.name} ${slcUser.lastname ?? ""}`.trim(),
                email: slcUser.email,
            });
            customerId = customer.id;
            // Guardar customerId en tu BD
            await prismaClient_1.prisma.users.update({
                where: { idUser: Number(userId) },
                data: { customerId: customer.id },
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
                active: 1,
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
                active: 1,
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
                active: 1,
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
        const { userId, paymentMethodId, amount, currency = "mxn", optionEnvio, idAddress, dataProduct, requiredFactura, } = req.body;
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
                shipping_method: optionEnvio,
                pay_method: "tarjeta_de_debito",
                createdAt: new Date(),
                paidAtOxxo: null,
                requiredFactura: requiredFactura == true ? 1 : 0,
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
        // if (paymentIntent.status === "succeeded") {
        // 4. Si el pago fue exitoso, actualizar la orden a "paid"
        await prismaClient_1.prisma.order.update({
            where: { idOrder: order.idOrder },
            data: {
                status: paymentIntent.status === "succeeded"
                    ? "paid"
                    : paymentIntent.status === "requires_action"
                        ? "charged_back"
                        : "rejected",
                stripePaymentIntentId: paymentIntent.id,
                createdAt: new Date(),
            },
        });
        const createShipment = await prismaClient_1.prisma.shipments.create({
            data: {
                orderId: Number(order.idOrder),
                status: "procesando",
                createdAt: new Date(),
                addressId: idAddress == 0 ? null : Number(idAddress),
            },
        });
        const slcUser = await prismaClient_1.prisma.users.findFirst({
            where: {
                idUser: Number(userId),
            },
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
            idUser: Number(userId),
            idShipment: Number(createShipment?.idShipment),
            idOrder: Number(order.idOrder),
            name: `${slcUser?.name} ${slcUser?.lastname == null ? "" : slcUser.lastname}`,
            method_pay: "tarjeta_de_debito",
            products: dataProduct?.map((item) => ({
                quantity: Number(item.quantity ?? 1),
                description: item.description,
                productName: item.name,
            })),
            totalAmount: amount / 100,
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
            statusPay: paymentIntent.status === "succeeded"
                ? "paid"
                : paymentIntent.status === "requires_action"
                    ? "charged_back"
                    : "rejected",
            statusShip: "procesando",
            requiredFactura: requiredFactura == true ? 1 : 0,
        });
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
        const slcUser = await prismaClient_1.prisma.users.findFirst({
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
            const createShipment = await prismaClient_1.prisma.shipments.create({
                data: {
                    orderId: Number(order.idOrder),
                    status: "procesando",
                    createdAt: new Date(),
                    addressId: null,
                },
            });
            (0, socket_handler_1.emitEvent)("newOrder", {
                idUser: Number(userId),
                idShipment: Number(createShipment?.idShipment),
                idOrder: Number(order.idOrder),
                name: `${slcUser?.name} ${slcUser?.lastname == null ? "" : slcUser.lastname}`,
                method_pay: methodPay == "efectivo_al_recoger"
                    ? "efectivo_sucursal"
                    : "tarjeta_sucursal",
                products: dataCart?.map((item) => ({
                    quantity: Number(item.quantity),
                    description: item.description,
                    productName: item.name,
                })),
                totalAmount: amount,
                address: "",
                statusPay: "payment_pending",
                statusShip: "procesando",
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
const cancelledCompra = async (req, res) => {
    try {
        const { idOrder, userId, stripePaymentIntentId } = req.body;
        if (!idOrder || !userId) {
            return res.status(400).json({
                ok: false,
                message: "Faltan campos obligarorios por enviar en el body json",
            });
        }
        if (stripePaymentIntentId) {
            const paymentIntent = await stripe_1.default.paymentIntents.retrieve(stripePaymentIntentId);
            const slcSales = await prismaClient_1.prisma.sales.findMany({
                where: {
                    orderId: idOrder,
                },
            });
            // ✅ Verifica el tipo de método de pago (ej: 'card', 'oxxo', etc.)
            const paymentMethodType = paymentIntent.payment_method_types[0];
            // ✅ Si el método NO es tarjeta, cancelar solo en base de datos (no refund)
            if (paymentMethodType !== "card") {
                await prismaClient_1.prisma.order.update({
                    where: { idOrder: Number(idOrder) },
                    data: {
                        status: "cancelled",
                        updatedAt: new Date(),
                    },
                });
                await prismaClient_1.prisma.sales.updateMany({
                    data: {
                        status: "cancelled",
                    },
                    where: {
                        userId: Number(userId),
                        orderId: Number(idOrder),
                        idSale: { in: slcSales.map((s) => Number(s.idSale)) },
                    },
                });
                const slcShipment = await prismaClient_1.prisma.shipments.findMany({
                    where: {
                        orderId: Number(idOrder),
                    },
                });
                await prismaClient_1.prisma.shipments.updateMany({
                    data: {
                        status: "cancelado",
                        createdAt: new Date(),
                    },
                    where: {
                        idShipment: { in: slcShipment.map((s) => Number(s.idShipment)) },
                        orderId: Number(idOrder),
                    },
                });
                const history = await prismaClient_1.prisma.$queryRawUnsafe((0, sales_query_1.querySales)({ idUser: userId }));
                (0, socket_handler_1.emitEvent)("cancelledCompra", {
                    idOrder: Number(idOrder),
                    idUser: Number(userId),
                    status: "cancelado",
                });
                return res.status(200).json({
                    ok: true,
                    message: "Compra cancelada correctamente (sin reembolso, método en efectivo)",
                    data: {
                        data: history ? (0, utils_1.parseBigInts)(history) : [],
                    },
                });
            }
            // ✅ Si es tarjeta, verificar estado del Intent y cancelar o reembolsar
            if (paymentIntent.status === "requires_payment_method" ||
                paymentIntent.status === "requires_capture" ||
                paymentIntent.status === "requires_confirmation" ||
                paymentIntent.status === "requires_action" ||
                paymentIntent.status === "processing") {
                //await stripe.paymentIntents.cancel(stripePaymentIntentId);
                if (!slcSales) {
                    return res.status(400).json({
                        ok: false,
                        message: `Ventas no encontradas mediante el idOrder ${idOrder}`,
                    });
                }
                await prismaClient_1.prisma.order.update({
                    where: { idOrder: Number(idOrder) },
                    data: {
                        status: "cancelled",
                        updatedAt: new Date(),
                    },
                });
                await prismaClient_1.prisma.sales.updateMany({
                    data: {
                        status: "cancelled",
                    },
                    where: {
                        userId: Number(userId),
                        orderId: { in: slcSales.map((sale) => Number(sale.orderId)) },
                        idSale: {
                            in: slcSales.map((sale) => Number(sale.idSale)),
                        },
                    },
                });
                const slcShipment = await prismaClient_1.prisma.shipments.findMany({
                    where: {
                        orderId: Number(idOrder),
                    },
                });
                await prismaClient_1.prisma.shipments.updateMany({
                    data: {
                        status: "cancelado",
                        createdAt: new Date(),
                    },
                    where: {
                        idShipment: { in: slcShipment.map((s) => Number(s.idShipment)) },
                        orderId: Number(idOrder),
                    },
                });
                const history = await prismaClient_1.prisma.$queryRawUnsafe((0, sales_query_1.querySales)({ idUser: userId }));
                (0, socket_handler_1.emitEvent)("cancelledCompra", {
                    idOrder: Number(idOrder),
                    idUser: Number(userId),
                    status: "cancelado",
                });
                return res.status(200).json({
                    ok: true,
                    message: "PaymentIntent cancelado correctamente",
                    data: {
                        data: history ? (0, utils_1.parseBigInts)(history) : [],
                    },
                });
            }
            // ✅ Si el pago ya fue completado, hacer reembolso
            if (paymentIntent.status === "succeeded") {
                const refund = await stripe_1.default.refunds.create({
                    payment_intent: stripePaymentIntentId,
                });
                const slcSales = await prismaClient_1.prisma.sales.findMany({
                    where: {
                        orderId: idOrder,
                    },
                });
                if (!slcSales) {
                    return res.status(400).json({
                        ok: false,
                        message: `Ventas no encontradas mediante el idOrder ${idOrder}`,
                    });
                }
                if (!refund) {
                    return res.status(400).json({
                        ok: false,
                        message: "No se pudo realizar el reembolso",
                    });
                }
                await prismaClient_1.prisma.order.update({
                    where: { idOrder: Number(idOrder) },
                    data: {
                        status: "refunded",
                        updatedAt: new Date(),
                    },
                });
                await prismaClient_1.prisma.sales.updateMany({
                    data: {
                        status: "cancelled",
                        createdAt: new Date(),
                    },
                    where: {
                        idSale: { in: slcSales.map((s) => Number(s.idSale)) },
                        orderId: Number(idOrder),
                    },
                });
                const slcShipment = await prismaClient_1.prisma.shipments.findMany({
                    where: {
                        orderId: Number(idOrder),
                    },
                });
                await prismaClient_1.prisma.shipments.updateMany({
                    data: {
                        status: "cancelado",
                        createdAt: new Date(),
                    },
                    where: {
                        idShipment: { in: slcShipment.map((s) => Number(s.idShipment)) },
                        orderId: Number(idOrder),
                    },
                });
                const history = await prismaClient_1.prisma.$queryRawUnsafe((0, sales_query_1.querySales)({ idUser: userId }));
                (0, socket_handler_1.emitEvent)("cancelledCompra", {
                    idOrder: Number(idOrder),
                    idUser: Number(userId),
                    status: "cancelado",
                });
                return res.status(200).json({
                    ok: true,
                    message: "Compra cancelada y reembolsada correctamente",
                    data: {
                        data: history ? (0, utils_1.parseBigInts)(history) : [],
                    },
                });
            }
            // ❌ Si el estado no es manejable
            return res.status(400).json({
                ok: false,
                message: `No se puede cancelar ni reembolsar el pago con estado: ${paymentIntent.status}`,
            });
        }
        else {
            // ❌ No hay Stripe PaymentIntent ID
            return res.status(400).json({
                ok: false,
                message: "No se proporcionó el ID del PaymentIntent de Stripe",
            });
        }
    }
    catch (error) {
        console.error("Error en cancelledCompra:", error);
        return res.status(500).json({
            ok: false,
            message: "Error interno del servidor",
            error: error instanceof Error ? error.message : error,
        });
    }
};
exports.cancelledCompra = cancelledCompra;
const updateStatusShipByOrden = async (req, res) => {
    try {
        const { idOrder, status, idUser } = req.body;
        if (!idOrder) {
            return res.status(400).json({
                ok: false,
                message: "Falta la prop de idOrder en el body json",
            });
        }
        const slcShipment = await prismaClient_1.prisma.shipments.findFirst({
            where: {
                orderId: Number(idOrder),
            },
        });
        if (!slcShipment) {
            return res
                .status(400)
                .json({
                ok: false,
                message: "Shipment no encontrado por orden " + idOrder,
            });
        }
        await prismaClient_1.prisma.shipments.update({
            data: {
                status,
                createdAt: new Date(),
            },
            where: {
                idShipment: Number(slcShipment?.idShipment),
            },
        });
        (0, socket_handler_1.emitToEvent)(String(idUser), "changeStatusShipment", {
            idShipment: Number(slcShipment?.idShipment),
            status,
        });
        return res.status(200).json({
            ok: true,
            message: "Estatus actualizado",
            data: {
                data: {
                    idShipment: Number(slcShipment?.idShipment),
                },
            },
        });
    }
    catch (error) {
        return res.status(400).json({
            ok: false,
            message: "Error interno del servidor",
            error: error.message,
        });
    }
};
exports.updateStatusShipByOrden = updateStatusShipByOrden;
const updateStatusPayByOrden = async (req, res) => {
    try {
        const { idOrder, status, idUser } = req.body;
        if (!idOrder || !status || !idUser) {
            return res.status(400).json({
                ok: false,
                message: "Faltan campos por mandar en el body json",
            });
        }
        let slcOrder = await prismaClient_1.prisma.order.findFirst({
            where: {
                idOrder: idOrder,
                userId: idUser,
            },
        });
        if (!slcOrder) {
            return res.status(400).json({
                ok: false,
                message: "Orden no encontrada",
            });
        }
        await prismaClient_1.prisma.order.update({
            where: {
                idOrder: idOrder,
                userId: idUser,
            },
            data: {
                status: status == "failed"
                    ? "rejected"
                    : status == "paid"
                        ? "paid"
                        : status == "payment_pending" || status == "pending"
                            ? "payment_pending"
                            : status == "charged_back"
                                ? "charged_back"
                                : status == "cancelled"
                                    ? "cancelled"
                                    : status == "refunded"
                                        ? "refunded"
                                        : "rejected",
                updatedAt: new Date(),
            },
        });
        let slcSales = await prismaClient_1.prisma.sales.findMany({
            where: {
                userId: idUser,
                orderId: idOrder,
            },
        });
        if (!slcSales) {
            return res.status(400).json({
                ok: false,
                message: "No se encotraron ventas con el orden " +
                    idOrder +
                    " y con el idUser " +
                    idUser,
            });
        }
        await prismaClient_1.prisma.sales.updateMany({
            where: {
                userId: idUser,
                orderId: idOrder,
            },
            data: {
                status: status == "paid"
                    ? "paid"
                    : status == "rejected" || status == "charged_back"
                        ? "failed"
                        : status == "pending" || status == "payment_pending"
                            ? "pending"
                            : status == "refunded"
                                ? "cancelled"
                                : status == "cancelled"
                                    ? "cancelled"
                                    : "failed",
            },
        });
        (0, socket_handler_1.emitToEvent)(String(idUser), "changeStatusPay", {
            idOrder,
            status,
        });
        return res.status(200).json({
            ok: true,
            message: "OK!",
            data: {
                data: {
                    idOrder,
                },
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
exports.updateStatusPayByOrden = updateStatusPayByOrden;
const removeCardByUser = async (req, res) => {
    try {
        const { idUser, pmIdCard } = req.body;
        if (!idUser || !pmIdCard) {
            return res.status(400).json({
                ok: false,
                message: "Faltan campos por enviar en el body",
            });
        }
        const slcPmidCard = await prismaClient_1.prisma.cards.findFirst({
            where: {
                cardId: pmIdCard,
            },
        });
        if (!slcPmidCard) {
            return res.status(400).json({
                ok: false,
                message: `Tarjeta no encontrada`,
            });
        }
        const removeCard = await stripe_1.default.paymentMethods.detach(slcPmidCard.cardId);
        if (removeCard) {
            await prismaClient_1.prisma.cards.update({
                where: {
                    idRegisterCard: slcPmidCard.idRegisterCard,
                },
                data: {
                    active: 0,
                },
            });
            const slcAllCardByIdUser = await prismaClient_1.prisma.cards.findMany({
                where: {
                    userId: Number(idUser),
                    active: 1,
                },
            });
            return res.status(200).json({
                ok: true,
                message: "OK!",
                data: {
                    data: slcAllCardByIdUser.map((item) => ({
                        ...item,
                        idRegisterCard: Number(item.idRegisterCard),
                        userId: Number(item.userId),
                    })),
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
exports.removeCardByUser = removeCardByUser;
//# sourceMappingURL=stripe.controller.js.map