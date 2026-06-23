"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.checkoutReturnRedirect = exports.getPaymentById = exports.webHookMP = exports.preferencePago = void 0;
exports.reconcileMercadoPagoPayment = reconcileMercadoPagoPayment;
const mercadopago_1 = require("mercadopago");
const prismaClient_1 = require("../db/prismaClient");
const socket_handler_1 = require("./../socket/socket.handler");
const mercadopago_2 = require("../config/mercadopago");
const process_order_after_payment_1 = require("../services/dicotech/process-order-after-payment");
const utils_1 = require("../services/utils");
const paymentValidation_1 = require("../services/paymentValidation");
const nodemailer_1 = require("./../config/nodemailer");
const process_order_after_payment_2 = require("../services/techsmart/process-order-after-payment");
const checkout_stock_validation_service_1 = require("../services/checkout-stock-validation.service");
const stock_validation_service_1 = require("../services/dicotech/stock-validation.service");
const techsmart_service_1 = require("../services/techsmart/techsmart.service");
const shipment_tracking_service_1 = require("../services/shipment-tracking.service");
const mercadopago_helpers_1 = require("../utils/mercadopago.helpers");
const preferencePago = async (req, res) => {
    const { userId, amount, dataProduct, requiredFactura } = req.body;
    let dataPurchase = req.body.dataPurchase;
    if (!userId || !dataPurchase || !dataProduct) {
        return res.status(400).json({
            ok: false,
            message: "Faltan campos por enviar",
        });
    }
    let calculated;
    try {
        const sanitizedPurchase = await (0, paymentValidation_1.sanitizeDataPurchaseForProducts)(dataProduct, dataPurchase);
        calculated = await (0, paymentValidation_1.calculateOrderTotal)(Number(userId), dataProduct, sanitizedPurchase);
        dataPurchase = sanitizedPurchase;
    }
    catch (error) {
        return res.status(400).json({
            ok: false,
            message: error.message,
        });
    }
    const roundedAmount = calculated.grandTotal;
    let newDataPurchase = Object.entries(dataPurchase).map((d) => {
        let key = d[0].toString().split("-");
        let objData = d[1];
        return {
            storeId: key[0],
            provider: key[1],
            data: objData,
        };
    });
    try {
        await (0, checkout_stock_validation_service_1.validateCheckoutStockForItems)(dataProduct.map((item) => ({
            idProduct: Number(item.idProduct),
            idProductExt: item.idProductExt?.toString() ?? null,
            quantity: Number(item.quantity),
            storeId: item.storeId ?? null,
        })), { ...(req.headers.authorization ? { authHeader: req.headers.authorization } : {}) });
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
            console.warn("[checkout] Proveedor externo no disponible; se permite continuar con el pago.", error instanceof Error ? error.message : error);
        }
        else {
            return res.status(503).json({
                ok: false,
                message: "No se pudo validar existencia de productos antes del checkout",
            });
        }
    }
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
    try {
        const productIds = dataProduct.map((p) => Number(p.idProduct));
        const dbProducts = await prismaClient_1.prisma.products.findMany({
            where: { idProduct: { in: productIds } },
        });
        const productMap = new Map();
        for (const p of dbProducts) {
            productMap.set(Number(p.idProduct), p);
        }
        const mpReturnConfig = (0, mercadopago_helpers_1.buildMercadoPagoPreferenceReturnConfig)();
        (0, mercadopago_helpers_1.assertMercadoPagoProductionCredentials)();
        const response = await new mercadopago_1.Preference(mercadopago_2.sdkMp).create({
            body: {
                items: [
                    ...dataProduct.map((product) => {
                        const dbProd = productMap.get(Number(product.idProduct));
                        return {
                            id: String(product?.idProduct),
                            title: dbProd?.name || product?.name,
                            quantity: Number(product?.quantity),
                            unit_price: Number(dbProd?.price || product?.price),
                        };
                    }),
                    ...(calculated.shippingTotal > 0
                        ? [
                            {
                                id: "shipping_cost",
                                title: "Costo de Envío",
                                quantity: 1,
                                unit_price: calculated.shippingTotal,
                            },
                        ]
                        : []),
                    ...(calculated.insuranceTotal > 0
                        ? [
                            {
                                id: "insurance_cost",
                                title: "Seguro de Envío",
                                quantity: 1,
                                unit_price: calculated.insuranceTotal,
                            },
                        ]
                        : []),
                ],
                payment_methods: (0, mercadopago_helpers_1.buildMercadoPagoPreferencePaymentMethods)(),
                metadata: {
                    id_order: Number(order.idOrder),
                    id_user: Number(userId),
                    idOrder: Number(order.idOrder),
                    idUser: Number(userId),
                },
                external_reference: String(order.idOrder),
                notification_url: (0, mercadopago_helpers_1.getMercadoPagoWebhookUrl)(),
                ...mpReturnConfig,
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
                data: dataProduct.map((item) => {
                    const dbProd = productMap.get(Number(item.idProduct));
                    return {
                        productId: Number(item.idProduct),
                        orderId: Number(order.idOrder),
                        userId: Number(order.userId),
                        quantity: Number(item.quantity),
                        total: Number(dbProd?.price || item.price) * Number(item.quantity),
                        status: "pending",
                    };
                }),
            });
            await prismaClient_1.prisma?.shipments?.createMany({
                //Esta si
                data: dataProduct?.map((item) => {
                    const findStoreId = newDataPurchase?.find((ndp) => (0, utils_1.normalizeStoreId)(ndp?.storeId) ===
                        (0, utils_1.normalizeStoreId)(item?.storeId));
                    return {
                        orderId: Number(order?.idOrder),
                        addressId: findStoreId?.data?.idAddress ?? null,
                        status: "procesando",
                        storeId: (0, utils_1.normalizeStoreId)(findStoreId?.storeId),
                        shipping_method: findStoreId?.data?.shipping_method ?? null,
                        createdAt: new Date(),
                        requireInsurance: findStoreId?.data?.seguroEnvio === true ? 1 : 0,
                    };
                }),
            });
            const slcUser = await prismaClient_1.prisma.users.findFirst({
                where: {
                    idUser: Number(userId),
                },
                include: {
                    billing: true,
                },
            });
            if (!slcUser) {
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
                totalAmount: roundedAmount,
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
                ok: true,
                data: {
                    ...response,
                    checkout_url: (0, mercadopago_helpers_1.resolveMercadoPagoCheckoutUrl)(response),
                    is_sandbox: (0, mercadopago_helpers_1.isMercadoPagoSandbox)(),
                    idOrder: Number(order.idOrder),
                },
            });
        }
    }
    catch (error) {
        await prismaClient_1.prisma.order.updateMany({
            where: { idOrder: order.idOrder },
            data: { status: "cancelled" },
        });
        const configError = typeof error?.message === "string" &&
            (error.message.includes("Mercado Pago") ||
                error.message.includes("back_url") ||
                error.message.includes("BASE_URL_APP_CLIENT") ||
                error.message.includes("MP_ACCESS_TOKEN"));
        const mpApiMessage = error?.cause?.[0]?.description ||
            error?.cause?.message ||
            error?.message;
        return res.status(configError ? 400 : 500).json({
            ok: false,
            message: configError
                ? error.message
                : "Error al crear preferencia de Mercado Pago",
            error: mpApiMessage,
        });
    }
};
exports.preferencePago = preferencePago;
const webHookMP = async (req, res) => {
    try {
        const event = req.body;
        console.log("event: ", event);
        // const xSignature = req.headers["x-signature"];
        // const xRequestId = req.headers["x-request-id"];
        // const dataID = event?.id;
        // if (!xSignature || !xRequestId || !dataID) {
        //   return res.status(400).send("Invalid request");
        // }
        // const parts = !Array.isArray(xSignature)
        //   ? xSignature.split(",").map((p: any) => p.trim())
        //   : xSignature.map((p: any) => p.trim());
        // let ts = "";
        // let hash = "";
        // for (const part of parts) {
        //   const [key, value] = part.split("=");
        //   if (key === "ts") ts = value;
        //   if (key === "v1") hash = value;
        // }
        // const secret = process.env.MP_CLIENT_SECRET!;
        // const manifest = `id:${dataID};request-id:${xRequestId};ts:${ts};`;
        // const calculatedHash = crypto
        //   .createHmac("sha256", secret)
        //   .update(manifest)
        //   .digest("hex");
        // if (calculatedHash !== hash) {
        //   console.error("HMAC verification failed", {
        //     calculatedHash,
        //     hash,
        //     manifest,
        //   });
        //   return res.status(400).send("Invalid signature");
        // }
        const isPaymentNotification = event?.type === "payment" ||
            (typeof event?.action === "string" &&
                event.action.startsWith("payment.")) ||
            (String(req.query?.topic || "") === "payment" && req.query?.id);
        if (!isPaymentNotification) {
            return res.sendStatus(200);
        }
        const payment = new mercadopago_1.Payment(mercadopago_2.sdkMp);
        const paymentIdRaw = event?.data?.id ??
            req.query?.id ??
            req.query?.["data.id"];
        const paymentId = String(paymentIdRaw);
        const respPayment = await payment.get({
            id: paymentId,
        });
        const paymentRecord = respPayment;
        const preferenceIdFromPayment = (0, mercadopago_helpers_1.getMercadoPagoPaymentPreferenceId)(paymentRecord);
        const status = respPayment.status;
        const metadata = respPayment.metadata;
        let idOrderMeta = Number(metadata?.id_order ?? metadata?.idOrder ?? 0);
        let idUserMeta = Number(metadata?.id_user ?? metadata?.idUser ?? 0);
        const externalRef = respPayment.external_reference;
        if (!idOrderMeta &&
            externalRef &&
            externalRef !== "null" &&
            Number.isFinite(Number(externalRef))) {
            idOrderMeta = Number(externalRef);
        }
        if (!idOrderMeta && preferenceIdFromPayment) {
            const orderByPreference = await prismaClient_1.prisma.order.findFirst({
                where: { idPreferenceMP: preferenceIdFromPayment },
            });
            if (orderByPreference) {
                idOrderMeta = Number(orderByPreference.idOrder);
                idUserMeta = Number(orderByPreference.userId);
            }
        }
        if (!idOrderMeta) {
            const orderByPayment = await prismaClient_1.prisma.order.findFirst({
                where: { idPayMP: paymentId },
            });
            if (orderByPayment) {
                idOrderMeta = Number(orderByPayment.idOrder);
                idUserMeta = Number(orderByPayment.userId);
            }
        }
        // 🔕 Ignorar todo lo que no sea pago final
        if (!["approved", "paid"].includes(status)) {
            return res.sendStatus(200);
        }
        if (!idOrderMeta || !idUserMeta) {
            console.error("Metadata incompleta", {
                metadata,
                external_reference: externalRef,
                preference_id: preferenceIdFromPayment,
                payment_id: paymentId,
            });
            return res.sendStatus(200);
        }
        let dataNewStock = [];
        let postPaymentContext = null;
        const isPaid = respPayment.status === "paid" || respPayment.status === "approved";
        const preSales = isPaid
            ? await prismaClient_1.prisma.sales.findMany({
                where: { orderId: idOrderMeta },
                include: { products: true, shipments: true },
            })
            : [];
        let fulfillmentAllowed = true;
        if (isPaid && preSales.length > 0) {
            fulfillmentAllowed = await (0, checkout_stock_validation_service_1.validateOrderStockBeforeWebhookFulfillment)(idOrderMeta, preSales);
            if (!fulfillmentAllowed) {
                await (0, nodemailer_1.sendEmailMailer)(`Orden ${idOrderMeta}: stock insuficiente tras pago MercadoPago. No se decrementó inventario ni se generaron pedidos de proveedor.`, `Stock insuficiente — orden ${idOrderMeta} (pago capturado)`);
            }
        }
        await prismaClient_1.prisma.$transaction(async (tx) => {
            // 🔐 CANDADO REAL (ANTI DUPLICADOS)
            const updatedOrder = await tx.order.updateMany({
                where: {
                    idOrder: idOrderMeta,
                    OR: [{ status: { not: "paid" } }, { idPayMP: null }],
                },
                data: {
                    pay_method: "mercadopago",
                    idPayMP: paymentId,
                    status: respPayment.status == "rejected"
                        ? "rejected"
                        : respPayment.status == "paid" || respPayment.status == "approved"
                            ? "paid"
                            : respPayment.status == "cancelled"
                                ? "cancelled"
                                : respPayment.status == "charged_back"
                                    ? "charged_back"
                                    : respPayment.status == "pending" ||
                                        respPayment.status == "payment_status" ||
                                        respPayment.status == "in_process"
                                        ? "payment_pending"
                                        : respPayment.status == "refunded"
                                            ? "refunded"
                                            : "rejected",
                    payment_plan: respPayment?.installments || null,
                    updatedAt: respPayment?.date_approved?.toString() || "",
                },
            });
            // 👉 Si nadie fue actualizado, otro webhook ya ganó
            if (updatedOrder.count === 0) {
                // console.log("Webhook duplicado ignorado:", paymentId);
                return;
            }
            const slcOrder = await prismaClient_1.prisma.order.findFirst({
                where: {
                    idOrder: idOrderMeta,
                },
            });
            const slcSales = await prismaClient_1.prisma.sales.findMany({
                where: { orderId: idOrderMeta },
                include: {
                    products: true,
                    shipments: true,
                },
            });
            // 2️⃣ Ventas
            await tx.sales.updateMany({
                where: {
                    userId: idUserMeta,
                    orderId: idOrderMeta,
                },
                data: {
                    status: respPayment.status == "rejected"
                        ? "failed"
                        : respPayment.status == "paid" || respPayment.status == "approved"
                            ? "paid"
                            : respPayment.status == "cancelled"
                                ? "cancelled"
                                : respPayment.status == "charged_back"
                                    ? "failed"
                                    : respPayment.status == "pending" ||
                                        respPayment.status == "payment_status" ||
                                        respPayment.status == "in_process"
                                        ? "pending"
                                        : respPayment.status == "refunded"
                                            ? "failed"
                                            : "failed",
                },
            });
            // 5️⃣ Envío
            const slcShipment = await tx.shipments.findMany({
                where: { orderId: idOrderMeta },
            });
            if (isPaid && fulfillmentAllowed) {
                // 3️⃣ Stock (CRÍTICO) — solo tras validación live previa
                for (const sale of slcSales) {
                    await tx.products.updateMany({
                        where: {
                            idProduct: Number(sale.productId),
                            stock: { gte: Number(sale.quantity) },
                        },
                        data: {
                            stock: { decrement: Number(sale.quantity) },
                        },
                    });
                    dataNewStock.push({
                        idProduct: Number(sale.productId),
                        stock: Number(sale.quantity),
                    });
                }
                // 4️⃣ Carrito
                // -------- CARRITO --------
                const slcCart = await prismaClient_1.prisma.carts.findFirst({
                    where: { userId: Number(slcOrder?.userId) },
                });
                if (slcCart) {
                    await prismaClient_1.prisma.cart_items.updateMany({
                        where: {
                            carId: slcCart.idCart,
                            productId: { in: slcSales.map((s) => Number(s.productId)) },
                        },
                        data: { active: 0, quantity: 0 },
                    });
                }
                postPaymentContext = {
                    idOrder: idOrderMeta,
                    userId: Number(slcOrder?.userId),
                    totalAmount: slcOrder?.totalAmount != null
                        ? Number(slcOrder.totalAmount)
                        : null,
                    slcSales,
                    slcShipment,
                };
            }
            (0, socket_handler_1.emitEvent)("updateOrder", {
                idUser: Number(slcOrder?.userId),
                idOrder: Number(slcOrder?.idOrder),
                method_pay: "mercadopago",
                totalAmount: slcOrder?.totalAmount,
                statusPay: respPayment.status == "rejected"
                    ? "rejected"
                    : respPayment.status == "paid" || respPayment.status == "approved"
                        ? "paid"
                        : respPayment.status == "cancelled"
                            ? "cancelled"
                            : respPayment.status == "charged_back"
                                ? "charged_back"
                                : respPayment.status == "pending" ||
                                    respPayment.status == "payment_status" ||
                                    respPayment.status == "in_process"
                                    ? "payment_pending"
                                    : respPayment.status == "refunded"
                                        ? "refunded"
                                        : "rejected", // Usa la variable que ya calculaste
                statusShip: "procesando",
            });
            (0, socket_handler_1.emitEvent)("updatedStock", dataNewStock);
            // console.log("enviando evento de removeStorageProgressPay2");
            // console.log("slcOrder", slcOrder);
            (0, socket_handler_1.emitToEvent)(`user-${Number(slcOrder?.userId)}`, "removeStorageProgressPay2", true);
            // emitEvent("removeProgressPay", {
            //   idUser: Number(slcOrder?.userId),
            // });
            dataNewStock = [];
        });
        if (postPaymentContext) {
            const { idOrder, slcSales, slcShipment } = postPaymentContext;
            try {
                await (0, shipment_tracking_service_1.assignCarrierTrackingNumbersForOrder)(idOrder);
            }
            catch (trackingError) {
                console.error("Error al asignar números de guía para la orden:", idOrder, trackingError);
            }
            try {
                if ((0, process_order_after_payment_1.orderHasDicotechProducts)(slcSales)) {
                    const dicoResult = await (0, process_order_after_payment_1.processDicotechOrderAfterPayment)(idOrder, slcSales, slcShipment);
                    if (!dicoResult.ok) {
                        console.warn(`[dicotech] Post-pago incompleto para orden ${idOrder}; pago y BD registrados.`, dicoResult);
                    }
                }
            }
            catch (error) {
                console.error("Error inesperado en lógica post-transacción con Dicotech:", error instanceof Error ? error.message : error);
            }
            if ((0, process_order_after_payment_2.orderHasTechSmartProducts)(slcSales)) {
                try {
                    const tsResult = await (0, process_order_after_payment_2.processTechSmartOrderAfterPayment)(idOrder);
                    if (!tsResult.ok) {
                        console.warn(`[techsmart] Post-pago incompleto para orden ${idOrder}; pago y BD registrados.`, tsResult);
                    }
                }
                catch (error) {
                    console.error("Error inesperado en lógica post-transacción con TechSmart:", error instanceof Error ? error.message : error);
                }
            }
        }
        return res.status(200).send("OK");
    }
    catch (error) {
        console.error(error);
        res.status(500).send("Error interno");
    }
};
exports.webHookMP = webHookMP;
/** Reutiliza la lógica del webhook cuando el usuario vuelve de MP antes de que llegue la notificación. */
async function reconcileMercadoPagoPayment(paymentId) {
    const fakeReq = {
        body: { type: "payment", data: { id: paymentId } },
        query: {},
    };
    const fakeRes = {
        sendStatus: () => fakeRes,
        status: () => ({ send: () => fakeRes }),
    };
    await (0, exports.webHookMP)(fakeReq, fakeRes);
}
const getPaymentById = async (req, res) => {
    try {
        const { paymentId, preferenceId } = req.body;
        const authReq = req;
        const idUser = authReq.body.idUser ?? authReq.idUser ?? undefined;
        if (!preferenceId && !paymentId) {
            return res.status(400).json({
                ok: false,
                message: "Falta preferenceId o paymentId",
            });
        }
        let slcOrder = null;
        if (preferenceId) {
            slcOrder = await prismaClient_1.prisma.order.findFirst({
                where: {
                    idPreferenceMP: preferenceId.toString(),
                    ...(idUser ? { userId: Number(idUser) } : {}),
                },
            });
            if (!slcOrder) {
                slcOrder = await prismaClient_1.prisma.order.findFirst({
                    where: { idPreferenceMP: preferenceId.toString() },
                });
            }
        }
        if (!slcOrder && paymentId) {
            slcOrder = await prismaClient_1.prisma.order.findFirst({
                where: { idPayMP: paymentId.toString() },
            });
        }
        if (!slcOrder) {
            return res.status(400).json({
                ok: false,
                message: "Orden no encontrada para este pago",
            });
        }
        const resolvedPreferenceId = preferenceId?.toString() || slcOrder.idPreferenceMP || null;
        let respPayment = null;
        if (paymentId) {
            try {
                const payment = new mercadopago_1.Payment(mercadopago_2.sdkMp);
                respPayment = await payment.get({ id: paymentId.toString() });
            }
            catch (error) {
                console.warn(`[Mercado Pago] No se pudo consultar payment_id=${paymentId}. ¿Credenciales de la misma cuenta que creó la preferencia?`, error);
            }
            const mpStatus = String(respPayment?.status || "");
            const isApproved = mpStatus === "approved" || mpStatus === "paid";
            if (isApproved && slcOrder.status !== "paid") {
                try {
                    await reconcileMercadoPagoPayment(String(paymentId));
                    slcOrder =
                        (await prismaClient_1.prisma.order.findFirst({
                            where: { idOrder: slcOrder.idOrder },
                        })) || slcOrder;
                }
                catch (error) {
                    console.error("[Mercado Pago] reconcile on return failed:", error);
                }
            }
        }
        if (!paymentId || !respPayment) {
            const syntheticStatus = slcOrder.status === "paid"
                ? "approved"
                : slcOrder.status === "rejected"
                    ? "rejected"
                    : "pending";
            return res.status(200).json({
                ok: true,
                data: {
                    data: {
                        id: slcOrder.idPayMP || paymentId || "",
                        status: syntheticStatus,
                        transaction_amount: Number(slcOrder.totalAmount),
                        date_approved: slcOrder.updatedAt || slcOrder.createdAt,
                        date_created: slcOrder.createdAt,
                        date_last_updated: slcOrder.updatedAt || slcOrder.createdAt,
                        preference_id: resolvedPreferenceId,
                        metadata: {
                            id_order: Number(slcOrder.idOrder),
                            id_user: Number(slcOrder.userId),
                            idOrder: Number(slcOrder.idOrder),
                            idUser: Number(slcOrder.userId),
                        },
                        external_reference: String(slcOrder.idOrder),
                    },
                },
            });
        }
        const enriched = {
            ...respPayment,
            transaction_amount: Number(respPayment.transaction_amount) || Number(slcOrder.totalAmount),
            date_approved: respPayment.date_approved ||
                respPayment.date_created ||
                slcOrder.updatedAt ||
                slcOrder.createdAt,
            date_created: respPayment.date_created ||
                slcOrder.createdAt,
            date_last_updated: respPayment.date_last_updated ||
                respPayment.date_approved ||
                slcOrder.updatedAt ||
                slcOrder.createdAt,
            preference_id: (0, mercadopago_helpers_1.getMercadoPagoPaymentPreferenceId)(respPayment) || resolvedPreferenceId,
            metadata: {
                ...(respPayment.metadata || {}),
                id_order: Number(respPayment.metadata?.id_order ??
                    respPayment.metadata?.idOrder ??
                    slcOrder.idOrder),
                id_user: Number(respPayment.metadata?.id_user ??
                    respPayment.metadata?.idUser ??
                    slcOrder.userId),
                idOrder: Number(slcOrder.idOrder),
                idUser: Number(slcOrder.userId),
            },
            external_reference: respPayment.external_reference &&
                respPayment.external_reference !== "null"
                ? respPayment.external_reference
                : String(slcOrder.idOrder),
        };
        return res.status(200).json({
            ok: true,
            data: { data: enriched },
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
//# sourceMappingURL=mercadopago.controller.js.map