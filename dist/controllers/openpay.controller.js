"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.updateStatusPayByOrden = exports.updateStatusShipByOrden = exports.changeStatusShipOrdenInvitado = exports.retryLinkPayOnline = exports.linkHtmlOnline = exports.linkPayOnline = exports.cancelledPaymantOpenPay = exports.retryPaymentOpenPay = exports.WebhookOpenPay = exports.getDataOrderOpenPay = exports.generateLinkOpenPay = void 0;
const prismaClient_1 = require("../db/prismaClient");
const openpay_1 = __importDefault(require("../config/openpay"));
const socket_handler_1 = require("./../socket/socket.handler");
const dotenv_1 = __importDefault(require("dotenv"));
const utils_1 = require("../services/utils");
const path_1 = __importDefault(require("path"));
const fs_1 = __importDefault(require("fs"));
const ejs_1 = __importDefault(require("ejs"));
const mercadopago_1 = require("../config/mercadopago");
const mercadopago_2 = require("mercadopago");
const dicotech_1 = require("./../config/dicotech");
const nodemailer_1 = require("./../config/nodemailer");
const process_order_after_payment_1 = require("../services/techsmart/process-order-after-payment");
const stock_validation_service_1 = require("../services/techsmart/stock-validation.service");
const techsmart_service_1 = require("../services/techsmart/techsmart.service");
const paymentValidation_1 = require("../services/paymentValidation");
dotenv_1.default.config({ path: ".env.prod" });
const generateLinkOpenPay = async (req, res) => {
    try {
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
                pay_method: "esperando",
                createdAt: new Date(),
                paidAtOxxo: null,
                requiredFactura: requiredFactura == true ? 1 : 0,
            },
        });
        const productIds = dataProduct.map((p) => Number(p.idProduct));
        const dbProducts = await prismaClient_1.prisma.products.findMany({
            where: { idProduct: { in: productIds } },
        });
        const productMap = new Map();
        for (const p of dbProducts) {
            productMap.set(Number(p.idProduct), p);
        }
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
                const findStoreId = newDataPurchase?.find((ndp) => (0, utils_1.normalizeStoreId)(ndp?.storeId) === (0, utils_1.normalizeStoreId)(item?.storeId));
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
        // await prisma?.shipments?.createMany({
        //   //Esta si
        //   data: newDataPurchase?.map((purchase) => ({
        //     orderId: Number(order?.idOrder),
        //     addressId:
        //       purchase?.data?.idAddress == 0 || !purchase?.data?.idAddress
        //         ? null
        //         : Number(purchase?.data?.idAddress),
        //     status: "procesando",
        //     storeId:
        //       purchase?.storeId == "null" || purchase?.storeId == null
        //         ? 0
        //         : Number(purchase.storeId),
        //     shipping_method: purchase?.data?.shipping_method,
        //     requireInsurance:
        //       purchase?.data?.costoSeguroEnvio != null &&
        //       purchase?.data?.costoSeguroEnvio != 0
        //         ? 1
        //         : 0,
        //   })),
        // });
        const sales = await prismaClient_1.prisma.sales.findMany({
            where: { orderId: Number(order.idOrder) },
        });
        const shipments = await prismaClient_1.prisma.shipments.findMany({
            where: { orderId: Number(order.idOrder) },
        });
        if (sales.length > 0 && shipments?.length > 0) {
            for (let index = 0; index < sales.length; index++) {
                const sale = sales[index];
                const shipment = shipments[index];
                await prismaClient_1.prisma.sales.update({
                    where: { idSale: Number(sale?.idSale) }, // actualizar solo esta venta
                    data: { shipmentId: Number(shipment?.idShipment) },
                });
            }
            const slcUser = await prismaClient_1.prisma.users.findFirst({
                where: {
                    idUser: Number(userId),
                },
                include: {
                    billing: true,
                },
            });
            if (slcUser) {
                const resp = await openpay_1.default.post(`/${process.env.MERCHANT_ID_OPENPAY}/checkouts`, {
                    amount: roundedAmount,
                    currency: "MXN",
                    description: `Pago de orden ${order.idOrder}`,
                    order_id: String(order.idOrder),
                    send_email: true,
                    customer: {
                        name: slcUser.name,
                        last_name: slcUser.lastname == null || slcUser.lastname == ""
                            ? " "
                            : slcUser.lastname,
                        phone_number: slcUser?.phone?.toString() || "555555555",
                        email: slcUser.email,
                    },
                    redirect_url: `${process.env.BASE_URL_APP_CLIENT}/estatusPay`,
                });
                if (resp.status == 200) {
                    const data = resp.data;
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
                        method_pay: "esperando",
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
                                    createdAt: slcUser?.billing?.[0]?.createdAt?.toLocaleString() ||
                                        "",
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
                        message: "Link de pago generado correctamente de open pay",
                        data: {
                            data: {
                                checkout_link: data.checkout_link,
                            },
                        },
                    });
                }
            }
        }
    }
    catch (error) {
        console.log(error);
        return res.status(500).json({
            ok: false,
            message: "Error interno del servidor",
            error: error.message,
        });
    }
};
exports.generateLinkOpenPay = generateLinkOpenPay;
const getDataOrderOpenPay = async (req, res) => {
    const { idTransaction, idOrder } = req.body;
    try {
        if (!idTransaction) {
            return res.status(400).json({
                ok: false,
                message: "Faltan campos por enviar en el body json",
            });
        }
        if (idTransaction) {
            if (idOrder) {
                const slcOrder = await prismaClient_1.prisma.order.findFirst({
                    where: {
                        idOrder: Number(idOrder),
                    },
                });
                if (!slcOrder) {
                    return res
                        .status(400)
                        .json({ ok: false, message: `Orden ${idOrder} no encontrada` });
                }
                if (slcOrder?.idPreferenceMP) {
                    //Pag[o] con Mercado Pago
                    const payment = new mercadopago_2.Payment(mercadopago_1.sdkMp);
                    const respPayment = await payment.get({
                        id: idTransaction.toString(),
                    });
                    if (respPayment) {
                        return res.status(200).json({
                            ok: true,
                            data: {
                                data: {
                                    ...respPayment,
                                    metadata: {
                                        id_order: slcOrder.idOrder,
                                        id_user: slcOrder.userId,
                                        idOrder: slcOrder.idOrder,
                                        idUser: slcOrder.userId,
                                        ...(respPayment.metadata || {}),
                                    },
                                },
                            },
                        });
                    }
                }
                else {
                    const resp = await openpay_1.default.get(`/${process.env.MERCHANT_ID_OPENPAY || ""}/charges/${idTransaction}`);
                    if (resp.status == 200) {
                        return res.status(200).json({
                            ok: true,
                            message: "OK!",
                            data: {
                                data: resp.data,
                            },
                        });
                    }
                }
            }
            else {
                const resp = await openpay_1.default.get(`/${process.env.MERCHANT_ID_OPENPAY || ""}/charges/${idTransaction}`);
                if (resp.status == 200) {
                    return res.status(200).json({
                        ok: true,
                        message: "OK!",
                        data: {
                            data: resp.data,
                        },
                    });
                }
            }
            //else {
            //}
        }
        else {
            return res
                .status(400)
                .json({ ok: false, message: "Transaccion no detectada" });
        }
    }
    catch (error) {
        if (error?.response?.status == 404) {
            return res.status(404).json({
                ok: false,
                message: "Transaccion no encontrada",
            });
        }
        if (idOrder) {
            const fallbackOrder = await prismaClient_1.prisma.order.findFirst({
                where: { idOrder: Number(idOrder) },
            });
            if (fallbackOrder) {
                return res.status(200).json({
                    ok: true,
                    data: {
                        data: {
                            id: idTransaction,
                            order_id: String(fallbackOrder.idOrder),
                            amount: Number(fallbackOrder.totalAmount),
                            status: fallbackOrder.status === "paid" ? "completed" : "in_progress",
                            payment_method: { type: "card" },
                        },
                    },
                });
            }
        }
        return res.status(500).json({
            ok: false,
            message: "Error interno del servidor",
            error: error?.message,
        });
    }
};
exports.getDataOrderOpenPay = getDataOrderOpenPay;
// if (typeof orderId === "string" && orderId.startsWith("ORD")) {
//       if (!event.transaction || event.transaction.refund)
//         return res.sendStatus(200);
//       const dataOrderInvitacion = await prisma.link_pagos.findFirst({
//         where: { referencia: orderId },
//       });
//       if (!dataOrderInvitacion) return res.sendStatus(200);
//       const products =
//         typeof dataOrderInvitacion?.products === "string"
//           ? JSON.parse(dataOrderInvitacion.products)
//           : (dataOrderInvitacion?.products ?? []);
//       // Método de pago
//       const payMethod = event.transaction.card
//         ? event.transaction.card.type === "debit"
//           ? "tarjeta_de_debito"
//           : "tarjeta_de_credito"
//         : event.transaction.payment_method?.type === "bank_transfer" ||
//             event.transaction.payment_method?.type === "bank_account"
//           ? "transferencia_bancaria"
//           : event.transaction.payment_method?.type === "store"
//             ? "oxxo"
//             : "esperando";
//       // Mapear status
//       let statusPay: link_pagos_status;
//       switch (event.type) {
//         case "charge.created":
//           statusPay = "payment_pending";
//           break;
//         case "charge.succeeded":
//           statusPay = "paid";
//           break;
//         case "charge.failed":
//           statusPay = "failed";
//           break;
//         case "charge.cancelled":
//           statusPay = "cancelled";
//           break;
//         default:
//           statusPay = "payment_pending";
//       }
//       // =============================
//       // TRANSACCIÓN SOLO BD
//       // =============================
//       await prisma.$transaction(async (tx) => {
//         await tx.link_pagos.updateMany({
//           where: { referencia: orderId },
//           data: {
//             status: statusPay,
//             pay_method: payMethod,
//             updatedAt: event.transaction.operation_date,
//           },
//         });
//         if (statusPay === "paid") {
//           // Actualizar stock
//           for (const product of products) {
//             await tx.products.updateMany({
//               where: {
//                 idProduct: Number(product.idProduct),
//                 stock: { gte: Number(product.quantity) },
//               },
//               data: { stock: { decrement: Number(product.quantity) } },
//             });
//           }
//         }
//       });
//       // =============================
//       // EMITS FUERA DE TRANSACCIÓN
//       // =============================
//       if (statusPay === "paid") {
//         const dataNewStock = products.map((p: any) => ({
//           idProduct: Number(p.idProduct),
//           stock: Number(p.quantity),
//         }));
//         emitEvent("updatedStock", dataNewStock);
//       }
//       emitEvent("updateOrderInvitacion", {
//         id: Number(dataOrderInvitacion?.idLinkPago),
//         idOrder: dataOrderInvitacion?.referencia,
//         referencia: orderId,
//         dataUser: [
//           {
//             name: dataOrderInvitacion?.name,
//             email: dataOrderInvitacion?.email,
//             phone1: dataOrderInvitacion?.phone,
//             lastName: dataOrderInvitacion?.lastname,
//           },
//         ],
//         products,
//         monto: dataOrderInvitacion?.monto,
//         pay_method: payMethod,
//         statusPay,
//         statusShip: "procesando",
//         updatedAt: event.transaction.operation_date,
//       });
//       return res.sendStatus(200);
//     }
const WebhookOpenPay = async (req, res) => {
    try {
        const event = req.body;
        console.log(event);
        const orderId = event?.transaction?.order_id;
        if (!orderId)
            return res.sendStatus(200);
        const resolveOrderStatus = (status) => {
            switch (status) {
                case "completed":
                    return "paid";
                case "failed":
                case "rejected":
                    return "rejected";
                case "cancelled":
                    return "cancelled";
                case "charged_back":
                    return "charged_back";
                case "refunded":
                    return "refunded";
                default:
                    return "rejected";
            }
        };
        const resolvePayMethod = (event) => {
            if (event.transaction.method === "card") {
                if (event.transaction.card?.type === "debit")
                    return "tarjeta_de_debito";
                if (event.transaction.card?.type === "credit")
                    return "tarjeta_de_credito";
                return "tarjeta";
            }
            if (event.transaction.method === "bank_transfer" ||
                event.transaction.method === "bank_account") {
                return "transferencia_bancaria";
            }
            if (event.transaction.method === "store") {
                return "oxxo";
            }
            return "esperando";
        };
        const FINAL_EVENTS = [
            "charge.succeeded",
            "charge.failed",
            "charge.rejected",
            "charge.cancelled",
            "charge.refunded",
            "charge.charged_back",
        ];
        const methodType = event.transaction?.method || event.transaction?.payment_method?.type;
        const isPendingCashOrTransfer = event?.type === "charge.created" &&
            event.transaction?.status === "in_progress" &&
            (methodType === "bank_transfer" ||
                methodType === "bank_account" ||
                methodType === "store");
        if (isPendingCashOrTransfer) {
            const slcOrder = await prismaClient_1.prisma.order.findFirst({
                where: { idOrder: Number(orderId) },
            });
            if (slcOrder && slcOrder.status !== "paid" && slcOrder.status !== "refunded" && slcOrder.status !== "cancelled") {
                const payMethod = resolvePayMethod(event);
                await prismaClient_1.prisma.order.update({
                    where: { idOrder: Number(orderId) },
                    data: { pay_method: payMethod },
                });
                const slcSales = await prismaClient_1.prisma.sales.findMany({
                    where: { orderId: Number(orderId) },
                });
                const slcCart = await prismaClient_1.prisma.carts.findFirst({
                    where: { userId: slcOrder.userId },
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
                (0, socket_handler_1.emitEvent)("updateOrder", {
                    idUser: Number(slcOrder.userId),
                    idOrder: Number(slcOrder.idOrder),
                    method_pay: payMethod,
                    totalAmount: slcOrder.totalAmount,
                    statusPay: slcOrder.status,
                    statusShip: "procesando",
                });
                (0, socket_handler_1.emitToEvent)(`user-${Number(slcOrder.userId)}`, "removeStorageProgressPay2", true);
            }
            return res.sendStatus(200);
        }
        if (!FINAL_EVENTS.includes(event.type)) {
            return res.sendStatus(200);
        }
        // NOTA: Estas consultas iniciales están bien fuera de la transacción
        const slcOrder = await prismaClient_1.prisma.order.findFirst({
            where: { idOrder: Number(orderId) },
        });
        if (!slcOrder || slcOrder.status === "paid") {
            return res.sendStatus(200);
        }
        if (slcOrder.status === "refunded" || slcOrder.status === "cancelled") {
            console.log(`Orden ${orderId} ya fue reembolsada o cancelada, ignorando charge.succeeded`);
            return res.sendStatus(200);
        }
        const pay_method = resolvePayMethod(event);
        await prismaClient_1.prisma.order.update({
            where: { idOrder: Number(orderId) },
            data: {
                pay_method: pay_method,
            },
        });
        const slcSales = await prismaClient_1.prisma.sales.findMany({
            where: { orderId: Number(orderId) },
            include: { products: true, shipments: true },
        });
        // const slcBranches = await prisma?.branches?.findMany();
        const slcShipment = await prismaClient_1.prisma?.shipments.findMany({
            where: { orderId: Number(orderId) },
        });
        if (slcSales.length === 0)
            return res.sendStatus(200);
        const payMethod = resolvePayMethod(event);
        const orderStatus = resolveOrderStatus(event.transaction.status);
        let dataNewStock = [];
        // =============================
        // 1. TRANSACCIÓN PRINCIPAL (SÓLO DB)
        // =============================
        // La transacción ahora es corta y solo contiene operaciones en la BD.
        await prismaClient_1.prisma.$transaction(async (tx) => {
            // -------- ORDER --------
            await tx.order.update({
                where: { idOrder: Number(orderId) },
                data: {
                    pay_method: payMethod,
                    status: orderStatus,
                    updatedAt: event.transaction.operation_date,
                    payment_plan: event.transaction.payment_plan?.payments ?? null,
                },
            });
            // -------- SALES --------
            await tx.sales.updateMany({
                where: { orderId: Number(orderId) },
                data: {
                    status: orderStatus === "paid" ? "paid" : "failed",
                },
            });
            // -------- STOCK (solo pago exitoso) --------
            if (event.type === "charge.succeeded" &&
                event.transaction.status !== "refunded") {
                // -------- CARRITO --------
                const slcCart = await prismaClient_1.prisma.carts.findFirst({
                    where: { userId: slcOrder.userId },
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
                // OPTIMIZACIÓN: Actualizar todo el stock de productos en una sola consulta
                const productUpdates = slcSales.map((sale) => ({
                    where: { idProduct: Number(sale.productId) },
                    data: { stock: { decrement: Number(sale.quantity) } },
                }));
                // Esto no es una función nativa de Prisma, pero ilustra la idea.
                // La forma correcta es usar updateMany con un filtro más complejo si es posible,
                // o si las actualizaciones son independientes, se pueden hacer en paralelo.
                // Sin embargo, el enfoque de bucle era el problema real.
                // Mantengámoslo pero seamos conscientes. Si son pocos productos, está bien.
                for (const update of productUpdates) {
                    await tx.products.updateMany({
                        where: {
                            idProduct: update.where.idProduct,
                            stock: { gte: update.data.stock.decrement }, // Asegurarse de que hay stock
                        },
                        data: update.data,
                    });
                }
                // OPTIMIZACIÓN: Actualizar stock por sucursal en una sola consulta
                if (slcShipment.length > 0) {
                    const storeIds = slcShipment.map((s) => s.storeId);
                    for (const sale of slcSales) {
                        const productId = Number(sale.productId);
                        const quantity = sale.quantity;
                        for (const storeId of storeIds) {
                            const currentStock = await tx.product_stock.findFirst({
                                where: {
                                    // Asumiendo que tu tabla tiene índice compuesto
                                    productId: Number(productId),
                                    branchId: Number(storeId),
                                },
                                select: { stock: true },
                            });
                            if (currentStock && currentStock.stock >= quantity) {
                                await tx.product_stock.updateMany({
                                    where: {
                                        productId: Number(productId),
                                        branchId: Number(storeId),
                                    },
                                    data: {
                                        stock: { decrement: quantity },
                                    },
                                });
                            }
                        }
                    }
                }
                // Preparamos los datos para el evento de socket, pero no los usamos aquí.
                dataNewStock = slcSales.map((sale) => ({
                    idProduct: Number(sale.productId),
                    stock: Number(sale.quantity),
                }));
                (0, socket_handler_1.emitToEvent)(`user-${Number(slcOrder.userId)}`, "removeStorageProgressPay2", true);
            }
            // -------- CARRITO --------
            const slcCart = await tx.carts.findFirst({
                where: { userId: slcOrder.userId },
            });
            if (slcCart) {
                await tx.cart_items.updateMany({
                    where: {
                        carId: slcCart.idCart,
                        productId: { in: slcSales.map((s) => Number(s.productId)) },
                    },
                    data: { active: 0, quantity: 0 },
                });
            }
            // -------- ENVÍO --------
            if (slcShipment.length > 0) {
                await tx.shipments.updateMany({
                    where: { orderId: Number(orderId) },
                    data: { status: "procesando" },
                });
            }
        }); // <-- FIN DE LA TRANSACCIÓN. Es rápida y atómica.
        // =============================
        // 2. LÓGICA POST-TRANSACCIÓN (APIS EXTERNAS, ETC.)
        // =============================
        // Si la transacción de la BD tuvo éxito, ahora hacemos las llamadas externas.
        // Si fallan, la venta ya quedó registrada en la BD, y podemos manejar el error
        // (ej: marcar la orden para revisión manual) sin deshacer la venta.
        if (event.type === "charge.succeeded" &&
            event.transaction.status !== "refunded") {
            const slcBranches = await prismaClient_1.prisma?.branches?.findMany();
            try {
                // Crear un mapa de branches para buscar más rápido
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
                // const itemsProviderDicotech = await Promise.all(
                //   slcSales
                //     .filter((s) => Number(s.products?.providerId) === 3)
                //     .map(async (s) => {
                //       const findBranch = await prisma.branches.findFirst({
                //         where: {
                //           idBranche: Number(s.shipments?.storeId),
                //           providerId: 3,
                //         },
                //       });
                //       const findPriceOriginProduct =
                //         await prisma.products_providers.findFirst({
                //           where: {
                //             idProductExt: s.products?.idProductExt!,
                //             providerId: 3,
                //           },
                //         });
                //       return {
                //         code: s.products?.idProductExt?.toString(),
                //         quantity: Number(s.quantity),
                //         price: Number(findPriceOriginProduct?.price),
                //         sucursal: findBranch?.name || null,
                //         storeId: Number(findBranch?.idBrancheExt),
                //         idProduct: Number(s?.productId),
                //       };
                //     }),
                // );
                if (itemsProviderDicotech.length > 0) {
                    //Solo para productos del proveedor 3 (DicoTech)
                    const requests = itemsProviderDicotech.map((item) => dicotech_1.clientDico.post("/services/create-purchase", {
                        order: {
                            id: String(slcOrder.idOrder),
                            // store: 4, //Pruebas,
                            store: Number(item?.storeId),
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
                                    orderId: Number(orderId),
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
                                                    order_id: String(orderId),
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
                                                where: { idShipment: Number(shipment?.idShipment) },
                                                data: { trackingNumber: uniqueGuia },
                                            });
                                            /// console.log(`Tracking actualizado: ${uniqueGuia}`);
                                        }
                                        // else {
                                        //   console.warn(
                                        //     `No se pudo actualizar tracking: ${uniqueGuia}`,
                                        //   );
                                        // }
                                    }
                                    catch (error) {
                                        await (0, nodemailer_1.sendEmailMailer)(JSON.stringify(error), "Ha ocurrido un error en el endpoint de services/create-purchase");
                                        // Aquí podrías usar una cola de retrabajo (queue) para reintentar más tarde.
                                    }
                                }
                            }
                        }
                        else {
                            await (0, nodemailer_1.sendEmailMailer)(JSON.stringify(dataRes), "Ha ocurrido un error en el endpoint de services/create-purchase");
                        }
                    });
                }
            }
            catch (error) {
                console.error("Error en lógica post-transacción con Dicotech:", error?.response || error);
            }
            if ((0, process_order_after_payment_1.orderHasTechSmartProducts)(slcSales)) {
                try {
                    await (0, process_order_after_payment_1.processTechSmartOrderAfterPayment)(Number(slcOrder.idOrder));
                }
                catch (error) {
                    console.error("Error en lógica post-transacción con TechSmart:", error?.response || error);
                    await (0, nodemailer_1.sendEmailMailer)(JSON.stringify(error?.response?.data || error?.message || error), `Ha ocurrido un error al generar pedido TechSmart para la orden ${slcOrder.idOrder}`);
                }
            }
        }
        // Los eventos de socket se emiten al final, después de todo el proceso.
        (0, socket_handler_1.emitEvent)("updateOrder", {
            idUser: Number(slcOrder.userId),
            idOrder: Number(slcOrder.idOrder),
            method_pay: resolvePayMethod(event),
            totalAmount: slcOrder.totalAmount,
            statusPay: orderStatus, // Usa la variable que ya calculaste
            statusShip: "procesando",
        });
        (0, socket_handler_1.emitEvent)("updatedStock", dataNewStock);
        (0, socket_handler_1.emitToEvent)(`user-${Number(slcOrder.userId)}`, "removeStorageProgressPay2", true);
        return res.sendStatus(200);
    }
    catch (error) {
        console.error("Webhook OpenPay error (DB Transaction):", error);
        // Si el error es de la transacción de la BD, es grave.
        // Devolver 200 para que OpenPay no reintente infinitamente si el error es recuperable,
        // pero registrar el error para una revisión manual.
        return res.sendStatus(200);
    }
};
exports.WebhookOpenPay = WebhookOpenPay;
const retryPaymentOpenPay = async (req, res) => {
    try {
        const { orderId, idUser, idAddress } = req.body; // El ID de la orden fallida
        // Obtienes la orden fallida
        const oldOrder = await prismaClient_1.prisma.order.findUnique({
            where: { idOrder: Number(orderId) },
            include: { sales: true },
        });
        if (!oldOrder) {
            return res.status(404).json({
                ok: false,
                message: "Orden no encontrada",
            });
        }
        const newOrder = await prismaClient_1.prisma.order.create({
            data: {
                userId: oldOrder.userId,
                totalAmount: oldOrder.totalAmount,
                status: "payment_pending",
                shipping_method: oldOrder.shipping_method,
                pay_method: "tarjeta_de_debito",
                requiredFactura: oldOrder.requiredFactura,
                createdAt: new Date(),
            },
        });
        // Copias los productos
        await prismaClient_1.prisma.sales.createMany({
            data: oldOrder.sales.map((item) => ({
                productId: item.productId,
                orderId: newOrder.idOrder,
                userId: newOrder.userId,
                quantity: item.quantity,
                total: item.total,
                status: "pending",
            })),
        });
        await prismaClient_1.prisma.shipments.create({
            data: {
                orderId: Number(newOrder.idOrder),
                status: "procesando",
                createdAt: new Date(),
                addressId: idAddress == 0 ? null : Number(idAddress),
            },
        });
        // Vuelves a generar el checkout de OpenPay
        const user = await prismaClient_1.prisma.users.findFirst({
            where: { idUser: Number(idUser) },
        });
        const resp = await openpay_1.default.post(`/${process.env.MERCHANT_ID_OPENPAY}/checkouts`, {
            amount: oldOrder.totalAmount,
            currency: "MXN",
            description: "Reintento de pago",
            order_id: String(newOrder.idOrder),
            send_email: false,
            customer: {
                name: user?.name,
                last_name: user?.lastname || " ",
                phone_number: "555555555",
                email: user?.email,
            },
            redirect_url: `http://localhost:3000/estatusPay`,
        });
        if (resp.status === 200) {
            return res.status(200).json({
                ok: true,
                message: "Nuevo link de pago generado correctamente",
                data: { checkout_link: resp.data.checkout_link },
            });
        }
    }
    catch (error) {
        return res.status(500).json({
            ok: false,
            message: "Error al reintentar el pago",
            error: error.message,
        });
    }
};
exports.retryPaymentOpenPay = retryPaymentOpenPay;
const cancelledPaymantOpenPay = async (req, res) => {
    try {
        const { idOrder, userId } = req.body;
        if (!idOrder || !userId) {
            return res.status(400).json({
                ok: false,
                message: "Faltan campos por enviar en el body json de cancelledPaypanopenpay",
            });
        }
        const slcOrder = await prismaClient_1.prisma.order.findUnique({
            where: {
                idOrder: Number(idOrder),
            },
        });
        if (!slcOrder) {
            return res.status(400).json({
                ok: false,
                message: `Orden ${idOrder} no encontrada`,
            });
        }
        if (slcOrder.idPayMP) {
            //Cancelar compra de mercado pago
            const payment = new mercadopago_2.Payment(mercadopago_1.sdkMp);
            const result = await payment.get({ id: slcOrder?.idPayMP?.toString() });
            if (!result) {
                return res
                    .status(400)
                    .json({ ok: false, message: "Pago no encontrado" });
            }
            const paymentId = slcOrder?.idPayMP?.toString();
            const refunded = new mercadopago_2.PaymentRefund(mercadopago_1.sdkMp);
            const refundedMP = await refunded.create({
                payment_id: paymentId?.toString(),
            });
            if (!refundedMP) {
                return res.status(400).json({
                    ok: false,
                    message: "No se pudo procesar la cancelación del pago, comuniquese con PCinBOX",
                });
            }
            // const slcSales = await prisma.sales.findMany({
            //   where: {
            //     orderId: idOrder,
            //   },
            // });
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
                    //  idSale: { in: slcSales.map((s) => Number(s.idSale)) },
                },
            });
            // const slcShipment = await prisma.shipments.findMany({
            //   where: {
            //     orderId: Number(idOrder),
            //   },
            // });
            await prismaClient_1.prisma.shipments.updateMany({
                data: {
                    status: "cancelado",
                    createdAt: new Date(),
                },
                where: {
                    // idShipment: {
                    //   in: slcShipment.map((s) => Number(s.idShipment)),
                    // },
                    orderId: Number(idOrder),
                },
            });
            (0, socket_handler_1.emitEvent)("cancelledCompra", {
                idOrder: Number(idOrder),
                idUser: Number(userId),
                status: "cancelado",
            });
            return res.status(200).json({
                ok: true,
                message: "Compra cancelada correctamente",
                data: {
                    data: {
                        idOrder: Number(idOrder),
                        idUser: Number(userId),
                        status: "cancelado",
                    },
                },
            });
        }
        else {
            if (slcOrder.pay_method == "tarjeta_de_credito" ||
                slcOrder.pay_method == "tarjeta_de_debito") {
                const resp = await openpay_1.default.get(`/${process.env.MERCHANT_ID_OPENPAY}/charges?order_id=${idOrder}`);
                console.log("resp de refund", resp.status);
                if (resp.status == 200) {
                    const transactionId = resp.data[0]?.id;
                    await openpay_1.default.post(`/${process.env.MERCHANT_ID_OPENPAY}/charges/${transactionId}/refund`, {
                        description: "Reembolso solicitado por el cliente",
                    });
                    // if (refund.data?.refund?.status === "completed") {
                    // Actualiza order
                    const orderUpdate = await prismaClient_1.prisma.order.updateMany({
                        where: { idOrder: idOrder },
                        data: { status: "cancelled", updatedAt: new Date() },
                    });
                    // Actualiza sales
                    const salesUpdate = await prismaClient_1.prisma.sales.updateMany({
                        where: { orderId: idOrder },
                        data: { status: "cancelled" },
                    });
                    // Actualiza shipments
                    const shipmentsUpdate = await prismaClient_1.prisma.shipments.updateMany({
                        where: { orderId: Number(idOrder) },
                        data: { status: "cancelado" },
                    });
                    (0, socket_handler_1.emitEvent)("cancelledCompra", {
                        idOrder: Number(idOrder),
                        idUser: Number(userId),
                        status: "cancelado",
                    });
                    return res.status(200).json({
                        ok: true,
                        message: "Compra cancelada correctamente",
                        data: {
                            data: {
                                idOrder: Number(idOrder),
                                idUser: Number(userId),
                                status: "cancelado",
                            },
                        },
                    });
                    //}
                }
            }
            else {
                // const slcSales = await prisma.sales.findMany({
                //   where: {
                //     orderId: idOrder,
                //   },
                // });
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
                        //  idSale: { in: slcSales.map((s) => Number(s.idSale)) },
                    },
                });
                // const slcShipment = await prisma.shipments.findMany({
                //   where: {
                //     orderId: Number(idOrder),
                //   },
                // });
                await prismaClient_1.prisma.shipments.updateMany({
                    data: {
                        status: "cancelado",
                        createdAt: new Date(),
                    },
                    where: {
                        //  idShipment: { in: slcShipment.map((s) => Number(s.idShipment)) },
                        orderId: Number(idOrder),
                    },
                });
                (0, socket_handler_1.emitEvent)("cancelledCompra", {
                    idOrder: Number(idOrder),
                    idUser: Number(userId),
                    status: "cancelado",
                });
                return res.status(200).json({
                    ok: true,
                    message: "Compra cancelada correctamente",
                    data: {
                        data: {
                            idOrder: Number(idOrder),
                            idUser: Number(userId),
                            status: "cancelado",
                        },
                    },
                });
                // const history = await prisma.$queryRawUnsafe(
                //   querySalesWithStatus(userId)
                // );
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
exports.cancelledPaymantOpenPay = cancelledPaymantOpenPay;
const linkPayOnline = async (req, res) => {
    try {
        const { name, lastname, email, phone, monto, products } = req.body;
        // Validación básica
        if (!name || !email || !phone || !monto || !products) {
            return res.status(400).json({
                ok: false,
                message: "Faltan campos por enviar",
            });
        }
        /* ============================
           1. CREAR CARGO A NIVEL COMERCIO (CHECKOUT)
        ============================ */
        const referencia = `ORD-${Date.now()}`;
        const respCharge = await openpay_1.default.post(`/${process.env.MERCHANT_ID_OPENPAY}/checkouts`, {
            amount: Number(monto),
            currency: "MXN",
            description: `Pago de orden ${referencia}`,
            order_id: String(referencia),
            send_email: true,
            customer: {
                name: name,
                last_name: lastname ?? null,
                phone_number: phone,
                email: email,
            },
            redirect_url: `https://server-pasarela-de-pagos-2e4098db43ab.herokuapp.com/api/v1/views/estatusPay`,
            // redirect_url: `${process.env.BASE_URL_APP_CLIENT}/estatusPay`,
        });
        const linkPago = respCharge.data.checkout_link;
        /* ============================
           2. GUARDAR EN BD
        ============================ */
        const insertRow = await prismaClient_1.prisma.link_pagos.create({
            data: {
                monto: Number(monto),
                // chargeId: respCharge.data.id,
                customerId: null, // no es necesario
                description: `Pago de orden ${referencia}`,
                email,
                lastname,
                name,
                referencia,
                status: "payment_pending",
                statusShip: "procesando",
                // linkPago,
                products,
                pay_method: "esperando",
                phone,
                expiredAt: new Date(calcularExpiracion(12)),
            },
        });
        /* ============================
           3. GENERAR HTML
        ============================ */
        /* ============================
           4. GENERAR PDF EN MEMORIA
        ============================ */
        // const browser = await puppeteer.launch({
        //   args: chromium.args,
        //   defaultViewport: chromium.defaultViewport,
        //   executablePath: await chromium.executablePath,
        //   headless: chromium.headless,
        // });
        // const page = await browser.newPage();
        // await page.setContent(html, { waitUntil: "networkidle0" });
        // const pdfBuffer = await page.pdf({
        //   format: "a4",
        //   printBackground: true,
        //   preferCSSPageSize: true,
        // });
        // await browser.close();
        // /* ============================
        //    5. ENVIAR PDF AL NAVEGADOR
        // ============================ */
        // res.set({
        //   "Content-Type": "application/pdf",
        //   "Content-Disposition": `attachment; filename=factura-${insertRow.referencia}.pdf`,
        //   "Content-Length": pdfBuffer.length,
        // });
        (0, socket_handler_1.emitEvent)("newOrderInvitacion", {
            id: insertRow?.idLinkPago,
            idOrder: referencia,
            referencia: insertRow?.referencia,
            dataUser: [
                {
                    name: insertRow?.name,
                    email: insertRow?.email,
                    phone1: insertRow?.phone,
                    lastName: insertRow?.lastname || "",
                },
            ],
            products: insertRow?.products,
            monto: insertRow?.monto,
            pay_method: "esperando",
            statusPay: "payment_pending",
            statusShip: "procesando",
            updatedAt: "",
        });
        // return res.send(pdfBuffer);
        return res.status(200).json({
            ok: true,
            link: `https://server-pasarela-de-pagos-2e4098db43ab.herokuapp.com/api/v1/openpay/linkHtmlOnline?idLinkPago=${insertRow?.idLinkPago}&referencia=${referencia}`,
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
exports.linkPayOnline = linkPayOnline;
const linkHtmlOnline = async (req, res) => {
    try {
        const { referencia, idLinkPago } = req.query;
        if (!referencia || !idLinkPago) {
            return res.status(400).json({
                ok: false,
                message: "Faltan parametros por enviar",
            });
        }
        const order = await prismaClient_1.prisma.link_pagos.findFirst({
            where: {
                referencia: referencia.toString(),
                idLinkPago: Number(idLinkPago),
            },
        });
        if (!order) {
            return res
                .status(400)
                .json({ ok: false, message: "Orden no encotrada en linkpagos" });
        }
        const pathHtml = path_1.default.resolve(__dirname, "../../src/views/linkPayOnline.ejs");
        if (!fs_1.default.existsSync(pathHtml)) {
            throw new Error(`No se encontró la plantilla en: ${pathHtml}`);
        }
        const total = Array.isArray(order.products)
            ? order.products.reduce((sum, p) => sum + p.price * p.quantity, 0)
            : 0;
        const html = await ejs_1.default.renderFile(pathHtml, {
            expiratedAt: order?.expiredAt.toLocaleString(),
            name: `${order.name} ${order.lastname ?? ""}`,
            email: order.email,
            phone: order.phone,
            referencia: order.referencia,
            products: order.products,
            total: total.toLocaleString("es-MX", {
                style: "currency",
                currency: "MXN",
            }),
            //link: order?.linkPago,
            createdAt: order?.createdAt.toLocaleString(),
        });
        return res.status(200).send(html);
    }
    catch (error) {
        return res.status(500).json({
            ok: false,
            message: "Error interno del servidor",
            error: error.message,
        });
    }
};
exports.linkHtmlOnline = linkHtmlOnline;
const retryLinkPayOnline = async (req, res) => {
    try {
        const { idOrder } = req.body;
        if (!idOrder) {
            return res
                .status(400)
                .json({ ok: false, message: "Se requiere el id de la orden" });
        }
        const slcOrder = await prismaClient_1.prisma.link_pagos.findFirst({
            where: {
                referencia: idOrder,
            },
        });
        if (!slcOrder) {
            return res
                .status(400)
                .json({ ok: false, message: "Orden no encontrada" });
        }
        const timestamp = Date.now();
        // await prisma.link_pagos.updateMany({
        //   where: {
        //     referencia: idOrder,
        //   },
        //   data: {
        //     newReferencia: `${idOrder}${timestamp}`,
        //   },
        // });
        const response = await openpay_1.default.post(`/${process.env.MERCHANT_ID_OPENPAY}/checkouts`, {
            amount: Number(slcOrder?.monto),
            currency: "MXN",
            description: `Reintento de pago ${idOrder}`,
            order_id: `${idOrder}${timestamp}`,
            customer: {
                name: slcOrder?.name,
                last_name: slcOrder?.lastname ?? null,
                phone_number: slcOrder?.phone,
                email: slcOrder?.email,
            },
            redirect_url: `https://server-pasarela-de-pagos-2e4098db43ab.herokuapp.com/api/v1/views/estatusPay`,
        });
        return res.json({
            payment_url: response.data.checkout_link,
        });
    }
    catch (error) {
        // console.log(error);
        return res.status(500).json({
            ok: false,
            error: error.message,
            message: "Error interno del servidor",
        });
    }
};
exports.retryLinkPayOnline = retryLinkPayOnline;
const changeStatusShipOrdenInvitado = async (req, res) => {
    try {
        const { idLinkPago, statusShip } = req.body;
        if (!idLinkPago || !statusShip) {
            return res.status(400).json({
                ok: false,
                message: "Falta por agregar el idLinkPago",
            });
        }
        const slcLinkPago = await prismaClient_1.prisma.link_pagos.findFirst({
            where: {
                idLinkPago: idLinkPago,
            },
        });
        if (slcLinkPago) {
            await prismaClient_1.prisma.link_pagos.updateMany({
                where: {
                    idLinkPago: idLinkPago,
                },
                data: {
                    statusShip: statusShip,
                },
            });
            return res.status(200).json({
                ok: true,
                message: "Status ship actualizado",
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
exports.changeStatusShipOrdenInvitado = changeStatusShipOrdenInvitado;
const updateStatusShipByOrden = async (req, res) => {
    try {
        const { idShipment, status, idUser } = req.body;
        if (!idShipment) {
            return res.status(400).json({
                ok: false,
                message: "Falta la prop de idShipment en el body json",
            });
        }
        const slcShipment = await prismaClient_1.prisma.shipments.findFirst({
            where: {
                idShipment: Number(idShipment),
            },
        });
        if (!slcShipment) {
            return res.status(400).json({
                ok: false,
                message: "Shipment no encontrado " + idShipment,
            });
        }
        await prismaClient_1.prisma.shipments.update({
            data: {
                status,
                createdAt: new Date(),
            },
            where: {
                idShipment: Number(idShipment),
            },
        });
        (0, socket_handler_1.emitToEvent)(`user-${Number(idUser)}`, "changeStatusShipment", {
            idShipment: Number(slcShipment?.idShipment),
            idOrder: Number(slcShipment?.orderId),
            status,
        });
        return res.status(200).json({
            ok: true,
            message: "Estatus actualizado",
            data: {
                data: {
                    idShipment: Number(slcShipment?.idShipment),
                    idOrder: Number(slcShipment?.orderId),
                    status: status,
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
const calcularExpiracion = (horas) => {
    const date = new Date();
    date.setHours(date.getHours() + horas);
    return date.toISOString().split(".")[0];
};
//# sourceMappingURL=openpay.controller.js.map