"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.cancelledPaymantOpenPay = exports.retryPaymentOpenPay = exports.WebhookOpenPay = exports.getDataOrderOpenPay = exports.generateLinkOpenPay = void 0;
const prismaClient_1 = require("../db/prismaClient");
const openpay_1 = __importDefault(require("../config/openpay"));
const socket_handler_1 = require("./../socket/socket.handler");
const dotenv_1 = __importDefault(require("dotenv"));
const sales_query_1 = require("../query/sales.query");
const utils_1 = require("../services/utils");
dotenv_1.default.config({ path: ".env.prod" });
const generateLinkOpenPay = async (req, res) => {
    try {
        const { userId, amount, optionEnvio, idAddress, dataProduct, requiredFactura, } = req.body;
        const order = await prismaClient_1.prisma.order.create({
            data: {
                userId: Number(userId),
                totalAmount: amount,
                status: "payment_pending",
                shipping_method: optionEnvio,
                pay_method: "esperando",
                createdAt: new Date(),
                paidAtOxxo: null,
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
            include: {
                billing: true,
            },
        });
        if (slcUser) {
            const resp = await openpay_1.default.post(`/${process.env.MERCHANT_ID_OPENPAY}/checkouts`, {
                amount: amount,
                currency: "MXN",
                description: `Pago de orden ${order.idOrder}`,
                order_id: String(order.idOrder),
                send_email: true,
                customer: {
                    name: slcUser.name,
                    last_name: slcUser.lastname == null || slcUser.lastname == ""
                        ? " "
                        : slcUser.lastname,
                    phone_number: "555555555",
                    email: slcUser.email,
                },
                redirect_url: `${process.env.BASE_URL_APP_CLIENT}/estatusPay`,
                // payment_plan: {
                //   payments: "3,6",
                //   payments_type: "WITHOUT_INTEREST",
                // },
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
                    idShipment: Number(createShipment?.idShipment),
                    idOrder: Number(order.idOrder),
                    name: `${slcUser?.name} ${slcUser?.lastname == null ? "" : slcUser.lastname}`,
                    dataUser: [
                        {
                            name: slcUser?.name,
                            lastName: slcUser?.lastname,
                            email: slcUser?.email,
                            phone1: slcAddress?.addresses?.phone1 || 0,
                            phone2: slcAddress?.addresses?.phone2 || 0,
                        },
                    ],
                    method_pay: "esperando",
                    products: dataProduct?.map((item) => ({
                        quantity: Number(item.quantity ?? 1),
                        description: item.description,
                        productName: item.name,
                    })),
                    totalAmount: amount,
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
                    statusPay: "pending",
                    statusShip: "procesando",
                    requiredFactura: order.requiredFactura && order.requiredFactura == 1 ? 1 : 0,
                    createdAt: new Date(),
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
    catch (error) {
        return res.status(500).json({
            ok: false,
            message: "Error interno del servidor",
            error: error.message,
        });
    }
};
exports.generateLinkOpenPay = generateLinkOpenPay;
const getDataOrderOpenPay = async (req, res) => {
    try {
        const { idTransaction } = req.body;
        if (!idTransaction) {
            return res.status(400).json({
                ok: false,
                message: "Faltan campos por enviar en el body json",
            });
        }
        // const slcOrderByUser = await prisma.order.findUnique({
        //   where: {
        //     idOrder: Number(idOrder),
        //     userId: Number(idUser),
        //   },
        // });
        // if (!slcOrderByUser) {
        //   return res.status(200).json({
        //     ok: true,
        //     message: "Vacio",
        //     data: {
        //       data: null,
        //     },
        //   });
        // }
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
    catch (error) {
        if (error.response.status == 404) {
            return res.status(404).json({
                ok: false,
                message: "Transaccion no encontrada",
            });
        }
        return res.status(500).json({
            ok: false,
            message: "Error interno del servidor",
            error: error.message,
        });
    }
};
exports.getDataOrderOpenPay = getDataOrderOpenPay;
// export const WebhookOpenPay = async (req: Request, res: Response) => {
//   try {
//     const event = req.body;
//     //event.transaction.status //charge_pending, in_progress, completed, failed, cancelled, refunded, chargeback
//     // event.transaction.order_id //idOrder
//     const slcOrder = await prisma.order.findFirst({
//       where: {
//         idOrder: Number(event.transaction.order_id),
//       },
//     });
//     if (!slcOrder) {
//       console.log(`No existe la orden con el id ${event.transaction.order_id}`);
//       return;
//     }
//     const slcSales = await prisma.sales.findMany({
//       where: {
//         orderId: Number(event.transaction.order_id),
//       },
//     });
//     if (!slcSales) {
//       return res.status(400).json({
//         ok: false,
//         message: `Ventas no encontradas mediante el idOrder ${Number(
//           event.transaction.order_id
//         )}`,
//       });
//     }
//     if (
//       event.type === "charge.succeeded" &&
//       event.transaction &&
//       !event.transaction.refund &&
//       event.transaction.status === "completed"
//     ) {
//       await prisma.order.update({
//         where: {
//           idOrder: Number(event.transaction.order_id),
//         },
//         data: {
//           pay_method: event.transaction.card
//             ? event.transaction.card.type == "debit"
//               ? "tarjeta_de_debito"
//               : "tarjeta_de_credito"
//             : event.transaction.payment_method.type == "bank_transfer"
//             ? "transferencia_bancaria"
//             : "oxxo",
//           status: "paid",
//           payment_plan: event?.transaction?.payment_plan
//             ? event?.transaction?.payment_plan?.payments
//             : null,
//         },
//       });
//       const slcCart = await prisma.carts.findFirst({
//         where: {
//           userId: slcOrder.userId,
//         },
//       });
//       if (!slcCart) {
//         return res
//           .status(400)
//           .json({ ok: false, message: "Carrito no encontrado" });
//       }
//       await prisma.sales.updateMany({
//         data: {
//           status: "paid",
//         },
//         where: {
//           userId: Number(slcOrder.userId),
//           orderId: { in: slcSales.map((sale) => Number(sale.orderId)) },
//           idSale: {
//             in: slcSales.map((sale) => Number(sale.idSale)),
//           },
//         },
//       });
//       await Promise.all(
//         slcSales.map((sale) =>
//           prisma.products.updateMany({
//             where: {
//               idProduct: Number(sale.productId),
//               stock: {
//                 gte: Number(sale.quantity),
//               },
//             },
//             data: {
//               stock: {
//                 decrement: Number(sale.quantity),
//               },
//             },
//           })
//         )
//       );
//       await prisma.cart_items.updateMany({
//         where: {
//           carId: slcCart.idCart,
//           productId: { in: slcSales.map((item) => Number(item.productId)) },
//         },
//         data: {
//           active: 0,
//           quantity: 0,
//         },
//       });
//       const slcShipment = await prisma.shipments.findFirst({
//         where: {
//           orderId: Number(slcOrder.idOrder),
//         },
//       });
//       if (!slcShipment) {
//         console.log("Shipment no encontrado de la orden " + slcOrder.idOrder);
//         return;
//       }
//       await prisma.shipments.update({
//         where: {
//           idShipment: slcShipment.idShipment,
//         },
//         data: {
//           status: "procesando",
//         },
//       });
//       emitEvent("updateOrder", {
//         idUser: Number(slcOrder.userId),
//         idShipment: Number(slcShipment?.idShipment),
//         idOrder: Number(slcOrder.idOrder),
//         method_pay: event.transaction.card
//           ? event.transaction.card.type == "debit"
//             ? "tarjeta_de_debito"
//             : "tarjeta_de_credito"
//           : event.transaction.payment_method.type == "bank_transfer"
//           ? "transferencia_bancaria"
//           : "oxxo",
//         totalAmount: slcOrder.totalAmount,
//         statusPay:
//           event.transaction.status == "charge_pending" ||
//           event.transaction.status == "in_progress"
//             ? "payment_pending"
//             : event.transaction.status == "completed"
//             ? "paid"
//             : event.transaction.status == "failed"
//             ? "rejected"
//             : event.transaction.status == "cancelled"
//             ? "cancelled"
//             : event.transaction.status == "refunded"
//             ? "refunded"
//             : event.transaction.status == "chargedback"
//             ? "charged_back"
//             : "rejected",
//         statusShip: "procesando",
//       });
//     } else if (
//       event.transaction &&
//       !event.transaction.refund &&
//       event.transaction.status != "completed"
//     ) {
//       await prisma.order.update({
//         where: {
//           idOrder: Number(event.transaction.order_id),
//         },
//         data: {
//           pay_method: event.transaction.card
//             ? event.transaction.card.type == "debit"
//               ? "tarjeta_de_debito"
//               : "tarjeta_de_credito"
//             : event.transaction.payment_method.type == "bank_transfer"
//             ? "transferencia_bancaria"
//             : event.transaction.method == "card"
//             ? "tarjeta_de_debito"
//             : event.transaction.method == "bank_transfer" ||
//               event.transaction.method == "bank_account"
//             ? "transferencia_bancaria"
//             : event.transaction.method == "store"
//             ? "oxxo"
//             : "esperando",
//           status:
//             event.transaction.status == "charge_pending" ||
//             event.transaction.status == "in_progress"
//               ? "payment_pending"
//               : event.transaction.status == "completed"
//               ? "paid"
//               : event.transaction.status == "failed"
//               ? "rejected"
//               : event.transaction.status == "cancelled"
//               ? "cancelled"
//               : event.transaction.status == "refunded"
//               ? "refunded"
//               : event.transaction.status == "chargedback"
//               ? "charged_back"
//               : "rejected",
//           payment_plan: event?.transaction?.payment_plan
//             ? event?.transaction?.payment_plan?.payments
//             : null,
//         },
//       });
//       await prisma.sales.updateMany({
//         data: {
//           status:
//             event.transaction.status == "cancelled"
//               ? "cancelled"
//               : event.transaction.status == "charge_pending" ||
//                 event.transaction.status == "in_progress"
//               ? "pending"
//               : event.transaction.status == "failed"
//               ? "failed"
//               : "cancelled",
//         },
//         where: {
//           userId: Number(slcOrder.userId),
//           orderId: { in: slcSales.map((sale) => Number(sale.orderId)) },
//           idSale: {
//             in: slcSales.map((sale) => Number(sale.idSale)),
//           },
//         },
//       });
//       const slcShipment = await prisma.shipments.findFirst({
//         where: {
//           orderId: Number(slcOrder.idOrder),
//         },
//       });
//       if (!slcShipment) {
//         console.log("Shipment no encontrado de la orden " + slcOrder.idOrder);
//         return;
//       }
//       await prisma.shipments.update({
//         where: {
//           idShipment: slcShipment.idShipment,
//         },
//         data: {
//           status:
//             event.transaction.status == "cancelled"
//               ? "cancelado"
//               : event.transaction.status == "charge_pending" ||
//                 event.transaction.status == "in_progress"
//               ? "procesando"
//               : "cancelado",
//         },
//       });
//       emitEvent("updateOrder", {
//         idUser: Number(slcOrder.userId),
//         idShipment: Number(slcShipment?.idShipment),
//         idOrder: Number(slcOrder.idOrder),
//         method_pay:
//           event.transaction.method == "card"
//             ? "tarjeta_de_debito"
//             : event.transaction.method == "bank_account"
//             ? "transferencia_bancaria"
//             : "oxxo",
//         totalAmount: slcOrder.totalAmount,
//         statusPay:
//           event.transaction.status == "charge_pending" ||
//           event.transaction.status == "in_progress"
//             ? "pending"
//             : event.transaction.status == "completed"
//             ? "paid"
//             : event.transaction.status == "failed"
//             ? "rejected"
//             : event.transaction.status == "cancelled"
//             ? "cancelled"
//             : event.transaction.status == "refunded"
//             ? "refunded"
//             : event.transaction.status == "chargedback"
//             ? "charged_back"
//             : "rejected",
//         statusShip: "procesando",
//       });
//     }
//     // }
//     // Verifica el tipo de evento
//     // Responde 200 OK para que Openpay sepa que lo recibiste
//     res.sendStatus(200);
//   } catch (error: any) {
//     return res.status(500).json({
//       ok: false,
//       message: "Error interno del servidor",
//       error: error.message,
//     });
//   }
// };
const WebhookOpenPay = async (req, res) => {
    try {
        const event = req.body;
        const orderId = Number(event?.transaction?.order_id);
        let dataNewStock = [];
        if (!orderId)
            return res.sendStatus(200);
        const slcOrder = await prismaClient_1.prisma.order.findFirst({
            where: { idOrder: orderId },
        });
        if (!slcOrder)
            return res.sendStatus(200);
        // 🔒 Idempotencia: no reprocesar órdenes ya pagadas
        if (slcOrder.status === "paid") {
            return res.sendStatus(200);
        }
        const slcSales = await prismaClient_1.prisma.sales.findMany({
            where: { orderId },
        });
        if (slcSales.length === 0) {
            return res.sendStatus(200);
        }
        // =============================
        // ✅ PAGO COMPLETADO
        // =============================
        if (event.type === "charge.succeeded" &&
            event.transaction &&
            !event.transaction.refund &&
            event.transaction.status === "completed") {
            await prismaClient_1.prisma.$transaction(async (tx) => {
                // 1️⃣ Orden
                await tx.order.update({
                    where: { idOrder: orderId },
                    data: {
                        pay_method: event.transaction.card
                            ? event.transaction.card.type === "debit"
                                ? "tarjeta_de_debito"
                                : "tarjeta_de_credito"
                            : event.transaction.payment_method?.type === "bank_transfer"
                                ? "transferencia_bancaria"
                                : "oxxo",
                        status: "paid",
                        payment_plan: event?.transaction?.payment_plan?.payments ?? null,
                    },
                });
                // 2️⃣ Ventas
                await tx.sales.updateMany({
                    where: {
                        userId: Number(slcOrder.userId),
                        orderId,
                    },
                    data: { status: "paid" },
                });
                // 3️⃣ Stock (CRÍTICO)
                for (const sale of slcSales) {
                    const result = await tx.products.updateMany({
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
                    // if (result.count === 0) {
                    //   throw new Error(
                    //     `Stock insuficiente para el producto ${sale.productId}`
                    //   );
                    // }
                }
                // 4️⃣ Carrito
                const slcCart = await tx.carts.findFirst({
                    where: { userId: slcOrder.userId },
                });
                if (slcCart) {
                    await tx.cart_items.updateMany({
                        where: {
                            carId: slcCart.idCart,
                            productId: {
                                in: slcSales.map((s) => Number(s.productId)),
                            },
                        },
                        data: { active: 0, quantity: 0 },
                    });
                }
                // 5️⃣ Envío
                const slcShipment = await tx.shipments.findFirst({
                    where: { orderId },
                });
                await tx.shipments.update({
                    where: { idShipment: slcShipment?.idShipment },
                    data: { status: "procesando" },
                });
                (0, socket_handler_1.emitEvent)("updateOrder", {
                    idUser: Number(slcOrder.userId),
                    idShipment: Number(slcShipment?.idShipment),
                    idOrder: Number(slcOrder.idOrder),
                    method_pay: event.transaction.card
                        ? event.transaction.card.type == "debit"
                            ? "tarjeta_de_debito"
                            : "tarjeta_de_credito"
                        : event.transaction.payment_method.type == "bank_transfer"
                            ? "transferencia_bancaria"
                            : "oxxo",
                    totalAmount: slcOrder.totalAmount,
                    statusPay: event.transaction.status == "charge_pending" ||
                        event.transaction.status == "in_progress"
                        ? "payment_pending"
                        : event.transaction.status == "completed"
                            ? "paid"
                            : event.transaction.status == "failed"
                                ? "rejected"
                                : event.transaction.status == "cancelled"
                                    ? "cancelled"
                                    : event.transaction.status == "refunded"
                                        ? "refunded"
                                        : event.transaction.status == "chargedback"
                                            ? "charged_back"
                                            : "rejected",
                    statusShip: "procesando",
                });
                (0, socket_handler_1.emitEvent)("updatedStock", dataNewStock);
                dataNewStock = [];
            });
        }
        // =============================
        // ⏳ PAGO NO COMPLETADO
        // =============================
        else if (event.transaction &&
            !event.transaction.refund &&
            event.transaction.status !== "completed") {
            await prismaClient_1.prisma.$transaction(async (tx) => {
                const statusPay = event.transaction.status === "charge_pending" ||
                    event.transaction.status === "in_progress"
                    ? "payment_pending"
                    : event.transaction.status === "failed"
                        ? "rejected"
                        : event.transaction.status === "cancelled"
                            ? "cancelled"
                            : "rejected";
                await tx.order.update({
                    where: { idOrder: orderId },
                    data: { status: statusPay },
                });
                await tx.sales.updateMany({
                    where: { orderId },
                    data: {
                        status: statusPay === "payment_pending"
                            ? "pending"
                            : statusPay === "cancelled"
                                ? "cancelled"
                                : "failed",
                    },
                });
                const slcShipment = await tx.shipments.findFirst({
                    where: { orderId },
                });
                if (slcShipment) {
                    await tx.shipments.update({
                        where: { idShipment: slcShipment.idShipment },
                        data: {
                            status: statusPay === "payment_pending" ? "procesando" : "cancelado",
                        },
                    });
                }
                (0, socket_handler_1.emitEvent)("updateOrder", {
                    idUser: Number(slcOrder.userId),
                    idShipment: Number(slcShipment?.idShipment),
                    idOrder: Number(slcOrder.idOrder),
                    method_pay: event.transaction.method == "card"
                        ? "tarjeta_de_debito"
                        : event.transaction.method == "bank_account"
                            ? "transferencia_bancaria"
                            : "oxxo",
                    totalAmount: slcOrder.totalAmount,
                    statusPay: event.transaction.status == "charge_pending" ||
                        event.transaction.status == "in_progress"
                        ? "pending"
                        : event.transaction.status == "completed"
                            ? "paid"
                            : event.transaction.status == "failed"
                                ? "rejected"
                                : event.transaction.status == "cancelled"
                                    ? "cancelled"
                                    : event.transaction.status == "refunded"
                                        ? "refunded"
                                        : event.transaction.status == "chargedback"
                                            ? "charged_back"
                                            : "rejected",
                    statusShip: "procesando",
                });
            });
        }
        return res.sendStatus(200);
    }
    catch (error) {
        console.error("Webhook OpenPay error:", error.message);
        return res.sendStatus(200); // OpenPay NO debe reintentar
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
        console.log(error);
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
        if (slcOrder.pay_method == "tarjeta_de_credito" ||
            slcOrder.pay_method == "tarjeta_de_debito") {
            const resp = await openpay_1.default.get(`/${process.env.MERCHANT_ID_OPENPAY}/charges?order_id=${idOrder}`);
            if (resp.status == 200) {
                const transactionId = resp.data[0]?.id;
                const refund = await openpay_1.default.post(`/${process.env.MERCHANT_ID_OPENPAY}/charges/${transactionId}/refund`, {
                    description: "Reembolso solicitado por el cliente",
                });
                if (refund.status == 200) {
                    const slcSales = await prismaClient_1.prisma.sales.findMany({
                        where: {
                            orderId: idOrder,
                        },
                    });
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
                    const history = await prismaClient_1.prisma.$queryRawUnsafe((0, sales_query_1.querySalesWithStatus)(userId));
                    (0, socket_handler_1.emitEvent)("cancelledCompra", {
                        idOrder: Number(idOrder),
                        idUser: Number(userId),
                        status: "cancelado",
                    });
                    return res.status(200).json({
                        ok: true,
                        message: "Compra cancelada correctamente",
                        data: {
                            data: history ? (0, utils_1.parseBigInts)(history) : [],
                        },
                    });
                }
            }
        }
        else {
            const slcSales = await prismaClient_1.prisma.sales.findMany({
                where: {
                    orderId: idOrder,
                },
            });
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
            const history = await prismaClient_1.prisma.$queryRawUnsafe((0, sales_query_1.querySalesWithStatus)(userId));
            (0, socket_handler_1.emitEvent)("cancelledCompra", {
                idOrder: Number(idOrder),
                idUser: Number(userId),
                status: "cancelado",
            });
            return res.status(200).json({
                ok: true,
                message: "Compra cancelada correctamente",
                data: {
                    data: history ? (0, utils_1.parseBigInts)(history) : [],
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
exports.cancelledPaymantOpenPay = cancelledPaymantOpenPay;
//# sourceMappingURL=openpay.controller.js.map