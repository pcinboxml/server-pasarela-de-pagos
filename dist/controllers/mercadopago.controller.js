"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.getPaymentById = exports.webHookMP = exports.preferencePago = void 0;
const mercadopago_1 = require("mercadopago");
const prismaClient_1 = require("../db/prismaClient");
const dotenv_1 = __importDefault(require("dotenv"));
const socket_handler_1 = require("./../socket/socket.handler");
const mercadopago_2 = require("../config/mercadopago");
const dicotech_1 = require("./../config/dicotech");
const utils_1 = require("../services/utils");
const paymentValidation_1 = require("../services/paymentValidation");
const nodemailer_1 = require("./../config/nodemailer");
const process_order_after_payment_1 = require("../services/techsmart/process-order-after-payment");
const stock_validation_service_1 = require("../services/techsmart/stock-validation.service");
const techsmart_service_1 = require("../services/techsmart/techsmart.service");
dotenv_1.default.config({ path: ".env.prod" });
const preferencePago = async (req, res) => {
    const { userId, dataPurchase, amount, dataProduct, requiredFactura } = req.body;
    if (!userId || !dataPurchase || !dataProduct) {
        return res.status(400).json({
            ok: false,
            message: "Faltan campos por enviar",
        });
    }
    let calculated;
    try {
        calculated = await (0, paymentValidation_1.calculateOrderTotal)(Number(userId), dataProduct, dataPurchase);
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
        await (0, stock_validation_service_1.validateTechSmartStockForCheckoutItems)(dataProduct.map((item) => ({
            idProduct: Number(item.idProduct),
            idProductExt: item.idProductExt?.toString() ?? null,
            quantity: Number(item.quantity),
            providerId: Number(item.providerId),
        })));
    }
    catch (error) {
        if (error instanceof techsmart_service_1.TechSmartValidationError) {
            return res.status(400).json({ ok: false, message: error.message });
        }
        return res.status(503).json({
            ok: false,
            message: "No se pudo validar existencia TechSmart antes del checkout",
        });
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
                notification_url: "https://server-pasarela-de-pagos-2e4098db43ab.herokuapp.com/api/v1/mercadopago/webHookMP",
                // notification_url:
                //   "https://bbb4-177-245-254-110.ngrok-free.app/api/v1/mercadopago/webHookMP", //Pruebas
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
                        requireInsurance: findStoreId?.data?.costoSeguroEnvio &&
                            Number(findStoreId.data.costoSeguroEnvio) > 0
                            ? 1
                            : 0,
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
                data: response,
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
exports.preferencePago = preferencePago;
const webHookMP = async (req, res) => {
    try {
        const event = req.body;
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
        if (event?.type !== "payment") {
            return res.sendStatus(200);
        }
        const payment = new mercadopago_1.Payment(mercadopago_2.sdkMp);
        const respPayment = await payment.get({
            id: event.data.id,
        });
        const paymentId = event.data.id.toString();
        const status = respPayment.status;
        const metadata = respPayment.metadata;
        const idOrderMeta = Number(metadata?.id_order ?? metadata?.idOrder ?? 0);
        const idUserMeta = Number(metadata?.id_user ?? metadata?.idUser ?? 0);
        // 🔕 Ignorar todo lo que no sea pago final
        if (!["approved", "paid"].includes(status)) {
            return res.sendStatus(200);
        }
        if (!idOrderMeta || !idUserMeta) {
            console.error("Metadata incompleta", metadata);
            return res.sendStatus(200);
        }
        let dataNewStock = [];
        await prismaClient_1.prisma.$transaction(async (tx) => {
            const slcBranches = await prismaClient_1.prisma?.branches?.findMany();
            // 🔐 CANDADO REAL (ANTI DUPLICADOS)
            const updatedOrder = await tx.order.updateMany({
                where: {
                    idOrder: idOrderMeta,
                    OR: [{ status: { not: "paid" } }, { idPayMP: null }],
                },
                data: {
                    pay_method: "mercadopago",
                    idPayMP: event?.data?.id.toString(),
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
            if (respPayment.status == "paid" || respPayment.status == "approved") {
                // 3️⃣ Stock (CRÍTICO)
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
                try {
                    const providerBranches = slcBranches
                        ?.filter((b) => Number(b?.providerId) === 3)
                        .reduce((acc, branch) => {
                        acc[branch.name] = branch;
                        return acc;
                    }, {});
                    // Mapeo de nombres a storeId
                    const storeIdMap = process.env.NODE_ENV !== "local" ? {
                        santafe: 34,
                        leon2: 30,
                    } : {
                        dicoags2: 26,
                        Arboledas: 4,
                    };
                    const itemsProviderDicotech = await Promise.all(slcSales
                        .filter((s) => Number(s.products?.providerId) === 3)
                        .map(async (s) => {
                        // Buscar branch correspondiente por storeId de la venta/envío (priorizando santafe/leon2 en local para evitar colisiones)
                        let getNameBranche = dicotech_1.BRANCHES_DICO?.find((bd) => Number(bd.id) === Number(s.shipments?.storeId) && (process.env.NODE_ENV !== "local" ? ["santafe", "leon2"].includes(bd.name) : ["dicoags2", "Arboledas"].includes(bd.name)));
                        if (!getNameBranche) {
                            getNameBranche = dicotech_1.BRANCHES_DICO?.find((bd) => Number(bd.id) === Number(s.shipments?.storeId));
                        }
                        if (!getNameBranche) {
                            getNameBranche = dicotech_1.BRANCHES_DICO?.find((bd) => providerBranches[bd.name]);
                        }
                        // Obtener precio de origen
                        const findPriceOrigin = await prismaClient_1.prisma?.products_providers?.findFirst({
                            where: {
                                idProductExt: s.products?.idProductExt?.toString(),
                                providerId: 3,
                            },
                        });
                        return {
                            code: s.products?.idProductExt?.toString(),
                            quantity: Number(s.quantity),
                            price: findPriceOrigin
                                ? Number(findPriceOrigin.price)
                                : Number(s.products?.price),
                            sucursal: getNameBranche?.name || null,
                            storeId: storeIdMap[getNameBranche?.name || ""] || getNameBranche?.id || 0,
                            idProduct: Number(s?.productId),
                        };
                    }));
                    if (itemsProviderDicotech.length > 0) {
                        const requests = itemsProviderDicotech.map((item) => dicotech_1.clientDico.post("/services/create-purchase", {
                            order: {
                                id: String(slcOrder?.idOrder),
                                //store: 4 //Pruebas,
                                store: item?.storeId,
                                items: [item],
                            },
                        }));
                        const responses = await Promise.all(requests);
                        // 👉 aquí tienes la data de cada petición
                        const dataResponses = responses.map((res) => res);
                        dataResponses.forEach(async (dataRes, index) => {
                            if (dataRes?.status === 200) {
                                await prismaClient_1.prisma.sales.updateMany({
                                    where: {
                                        orderId: Number(slcOrder?.idOrder),
                                        productId: Number(itemsProviderDicotech[index]?.idProduct),
                                    },
                                    data: {
                                        shipmentId: slcShipment[index]?.idShipment
                                            ? Number(slcShipment[index]?.idShipment)
                                            : 0,
                                        purchaseId: dataRes.data?.response?.data?.purchase_id.toString(),
                                        invoiceNumber: dataRes.data?.response?.data?.invoice_number.toString(),
                                    },
                                });
                                if (slcShipment) {
                                    for (let shipment of slcShipment) {
                                        if (["paqueteexpress", "estafeta"].includes(shipment?.shipping_method)) {
                                            let uniqueGuia = null;
                                            let exists = true;
                                            while (exists) {
                                                uniqueGuia = (0, utils_1.generateNumberFromUUID)(10);
                                                // Esta consulta puede ser lenta si hay muchos envíos.
                                                // Considera un índice en `trackingNumber`.
                                                const result = await prismaClient_1.prisma.shipments.findFirst({
                                                    where: { trackingNumber: uniqueGuia },
                                                });
                                                if (!result)
                                                    exists = false;
                                            }
                                            try {
                                                const setTracking = await dicotech_1.clientDico?.post("/services/set-tracking", {
                                                    orders: [
                                                        {
                                                            purchase_id: dataRes.data.response.data.purchase_id,
                                                            order_id: String(slcOrder?.idOrder),
                                                            global_b64_pdf: "0",
                                                            tracking_data: [
                                                                {
                                                                    shipping_id: uniqueGuia,
                                                                    tracking: uniqueGuia,
                                                                    base64_pdf: "0",
                                                                },
                                                            ],
                                                        },
                                                    ],
                                                });
                                                if (setTracking?.status === 200) {
                                                    await prismaClient_1.prisma.shipments.update({
                                                        where: {
                                                            idShipment: Number(shipment?.idShipment),
                                                        },
                                                        data: { trackingNumber: uniqueGuia },
                                                    });
                                                    //console.log(`Tracking actualizado: ${uniqueGuia}`);
                                                }
                                                // else {
                                                //   console.warn(
                                                //     `No se pudo actualizar tracking: ${uniqueGuia}`,
                                                //   );
                                                // }
                                            }
                                            catch (error) {
                                                console.error("Error al enviar tracking a cliente externo:", error);
                                                // Aquí podrías usar una cola de retrabajo (queue) para reintentar más tarde.
                                            }
                                        }
                                    }
                                }
                            }
                        });
                    }
                }
                catch (error) {
                    console.error("Error en lógica post-transacción con Dicotech:", error?.response || error);
                }
                if ((0, process_order_after_payment_1.orderHasTechSmartProducts)(slcSales)) {
                    try {
                        await (0, process_order_after_payment_1.processTechSmartOrderAfterPayment)(Number(slcOrder?.idOrder));
                    }
                    catch (error) {
                        console.error("Error en lógica post-transacción con TechSmart:", error?.response || error);
                        await (0, nodemailer_1.sendEmailMailer)(JSON.stringify(error?.response?.data || error?.message || error), `Ha ocurrido un error al generar pedido TechSmart para la orden ${slcOrder?.idOrder}`);
                    }
                }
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
        return res.status(200).send("OK");
    }
    catch (error) {
        console.error(error);
        res.status(500).send("Error interno");
    }
};
exports.webHookMP = webHookMP;
const getPaymentById = async (req, res) => {
    try {
        const { idUser, paymentId, preferenceId } = req.body;
        if (!idUser || !preferenceId) {
            return res
                .status(400)
                .json({ ok: false, message: "Faltan campos por enviar" });
        }
        const slcOrder = await prismaClient_1.prisma.order.findFirst({
            where: {
                userId: Number(idUser),
                idPreferenceMP: preferenceId.toString(),
            },
        });
        if (!slcOrder) {
            return res
                .status(400)
                .json({ ok: false, message: "Preferencia no encontrada" });
        }
        if (!paymentId) {
            const syntheticStatus = slcOrder.status === "paid"
                ? "approved"
                : slcOrder.status === "rejected"
                    ? "rejected"
                    : "pending";
            return res.status(200).json({
                ok: true,
                data: {
                    data: {
                        id: slcOrder.idPayMP || "",
                        status: syntheticStatus,
                        transaction_amount: Number(slcOrder.totalAmount),
                        metadata: {
                            id_order: Number(slcOrder.idOrder),
                            id_user: Number(slcOrder.userId),
                            idOrder: Number(slcOrder.idOrder),
                            idUser: Number(slcOrder.userId),
                        },
                    },
                },
            });
        }
        const payment = new mercadopago_1.Payment(mercadopago_2.sdkMp);
        const respPayment = await payment.get({ id: paymentId.toString() });
        if (!respPayment) {
            return res.status(400).json({ ok: false, message: "Pago no encontrado" });
        }
        const enriched = {
            ...respPayment,
            metadata: {
                id_order: respPayment.metadata?.id_order ??
                    respPayment.metadata?.idOrder ??
                    slcOrder.idOrder,
                id_user: respPayment.metadata?.id_user ??
                    respPayment.metadata?.idUser ??
                    slcOrder.userId,
                idOrder: slcOrder.idOrder,
                idUser: slcOrder.userId,
                ...(respPayment.metadata || {}),
            },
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
//# sourceMappingURL=mercadopago.controller.js.map