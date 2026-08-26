"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.updateStatusPayByOrden = exports.updateStatusShipByOrden = exports.changeStatusShipOrdenInvitado = exports.retryLinkPayOnline = exports.linkHtmlOnline = exports.linkPayOnline = exports.cancelledPaymantOpenPay = exports.retryPaymentOpenPay = exports.WebhookOpenPay = exports.getDataOrderOpenPay = exports.generateLinkOpenPay = void 0;
const prismaClient_1 = require("../db/prismaClient");
const openpay_1 = __importDefault(require("../config/openpay"));
const socket_handler_1 = require("./../socket/socket.handler");
const utils_1 = require("../services/utils");
const paymentWebhook_service_1 = require("../services/paymentWebhook.service");
const webhook_dedup_service_1 = require("../services/webhook-dedup.service");
const path_1 = __importDefault(require("path"));
const fs_1 = __importDefault(require("fs"));
const ejs_1 = __importDefault(require("ejs"));
const mercadopago_1 = require("../config/mercadopago");
const mercadopago_2 = require("mercadopago");
const orderCancellation_service_1 = require("../services/orderCancellation.service");
const shippingCalculation_service_1 = require("../services/shippingCalculation.service");
const order_shipment_service_1 = require("../services/order-shipment.service");
const order_rollback_util_1 = require("../utils/order-rollback.util");
const webhookRetry_util_1 = require("../utils/webhookRetry.util");
const stock_validation_service_1 = require("../services/dicotech/stock-validation.service");
function resolveOpenPayMethod(event) {
    if (event.transaction.method === "card") {
        if (event.transaction.card?.type === "debit")
            return "tarjeta_de_debito";
        if (event.transaction.card?.type === "credit")
            return "tarjeta_de_credito";
        return "tarjeta_de_debito";
    }
    if (event.transaction.method === "bank_transfer" ||
        event.transaction.method === "bank_account") {
        return "transferencia_bancaria";
    }
    if (event.transaction.method === "store") {
        return "oxxo";
    }
    return "esperando";
}
function isOfflineOpenPayTransaction(transaction) {
    const method = transaction?.method ?? transaction?.payment_method?.type;
    const paymentType = transaction?.payment_method?.type;
    return (method === "bank_transfer" ||
        method === "bank_account" ||
        method === "store" ||
        paymentType === "bank_transfer" ||
        paymentType === "bank_account" ||
        paymentType === "store");
}
async function handleOfflinePaymentCreated(event, orderId) {
    try {
        const slcOrder = await prismaClient_1.prisma.order.findFirst({
            where: { idOrder: orderId },
        });
        if (!slcOrder)
            return;
        const slcSales = await prismaClient_1.prisma.sales.findMany({
            where: { orderId },
        });
        if (!slcSales.length)
            return;
        const payMethod = resolveOpenPayMethod(event);
        await prismaClient_1.prisma.order.updateMany({
            where: { idOrder: orderId, status: { not: "paid" } },
            data: {
                pay_method: payMethod,
                status: "payment_pending",
                updatedAt: event.transaction?.operation_date ?? new Date(),
            },
        });
        const shipment = await prismaClient_1.prisma.shipments.findFirst({
            where: { orderId },
            orderBy: { idShipment: "asc" },
        });
        (0, socket_handler_1.emitEvent)("updateOrder", {
            idUser: Number(slcOrder.userId),
            idOrder: orderId,
            method_pay: payMethod,
            statusPay: "payment_pending",
            statusShip: shipment?.status ?? "procesando",
            totalAmount: Number(slcOrder.totalAmount),
        });
    }
    catch (error) {
        console.warn("[webhook] Error en pago offline OpenPay (OXXO/transferencia)", {
            orderId,
            error,
        });
    }
}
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
const generateLinkOpenPay = async (req, res) => {
    let createdOrderId = null;
    try {
        const { dataPurchase, amount, dataProduct, requiredFactura } = req.body;
        const userId = resolveAuthenticatedUserId(req, req.body?.userId);
        if (!userId || !dataPurchase || !dataProduct) {
            return res.status(userId ? 400 : 403).json({
                ok: false,
                message: userId
                    ? "No pudimos iniciar el pago. Revisa productos, entrega y monto, e inténtalo de nuevo."
                    : "Tu sesión no es válida. Inicia sesión nuevamente.",
            });
        }
        const numericAmount = Number(amount);
        if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
            return res.status(400).json({
                ok: false,
                message: "El monto de pago no es válido. Vuelve al resumen e inténtalo de nuevo.",
            });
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
        // Validar stock en Dicotech
        try {
            await (0, stock_validation_service_1.validateDicotechStockForCheckoutItems)(trustedProducts.map((item) => ({
                idProduct: Number(item.idProduct),
                idProductExt: item.idProductExt?.toString() ?? null,
                quantity: Number(item.quantity),
                storeId: item.storeId ?? null,
            })));
        }
        catch (error) {
            if (createdOrderId)
                await (0, order_rollback_util_1.rollbackCreatedOrder)(createdOrderId);
            return res.status(400).json({
                ok: false,
                message: error.message || "Stock insuficiente en Dicotech",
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
        createdOrderId = Number(order.idOrder);
        await (0, order_shipment_service_1.persistCheckoutSalesAndShipments)({
            orderId: Number(order.idOrder),
            userId: Number(userId),
            trustedProducts,
            purchaseGroups: newDataPurchase,
            resolveStoreId: (item) => (0, utils_1.resolveShipmentStoreId)(item, newDataPurchase),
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
            if (resp.status >= 200 && resp.status < 300) {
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
                    products: trustedProducts?.map((item) => ({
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
                            idOrder: Number(order.idOrder),
                        },
                    },
                });
            }
            await (0, order_rollback_util_1.rollbackCreatedOrder)(Number(order.idOrder));
            return res.status(502).json({
                ok: false,
                message: "OpenPay no devolvió un enlace de pago válido",
            });
        }
        await (0, order_rollback_util_1.rollbackCreatedOrder)(Number(order.idOrder));
        return res.status(404).json({
            ok: false,
            message: "Usuario no encontrado",
        });
    }
    catch (error) {
        console.log(error);
        if (createdOrderId) {
            await (0, order_rollback_util_1.rollbackCreatedOrder)(createdOrderId);
        }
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
        const { idTransaction, idOrder } = req.body;
        if (!idTransaction) {
            return res.status(400).json({
                ok: false,
                message: "No encontramos la referencia del pago. Regresa desde el resumen de compra.",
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
                                data: respPayment,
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
        const orderId = Number(event?.transaction?.order_id);
        if (!orderId || !event?.transaction) {
            return res.sendStatus(200);
        }
        const isOfflinePendingCharge = event?.type === "charge.created" &&
            ["in_progress", "charge_pending"].includes(event.transaction?.status) &&
            isOfflineOpenPayTransaction(event.transaction);
        if (isOfflinePendingCharge) {
            await handleOfflinePaymentCreated(event, orderId);
            return res.sendStatus(200);
        }
        const FINAL_EVENTS = [
            "charge.succeeded",
            "charge.failed",
            "charge.rejected",
            "charge.cancelled",
            "charge.refunded",
            "charge.charged_back",
        ];
        if (!FINAL_EVENTS.includes(event.type)) {
            return res.sendStatus(200);
        }
        const orderStatus = (0, paymentWebhook_service_1.mapOpenPayTransactionToOrderStatus)(event.type, event.transaction?.status ?? "");
        if (!orderStatus) {
            return res.sendStatus(200);
        }
        const webhookPayload = {
            provider: "openpay",
            orderId,
            payMethod: resolveOpenPayMethod(event),
            orderStatus,
            paymentPlan: event.transaction.payment_plan?.payments ?? null,
            updatedAt: event.transaction.operation_date,
        };
        if (event.type === "charge.succeeded") {
            webhookPayload.paidAmount = Number(event.transaction.amount);
        }
        const eventId = (0, webhook_dedup_service_1.buildOpenPayWebhookEventId)(event);
        const shouldProcess = await (0, webhook_dedup_service_1.shouldProcessWebhookEvent)({
            gateway: "openpay",
            eventId,
            orderId,
        });
        if (!shouldProcess) {
            console.log("[webhook] OpenPay: evento duplicado omitido", { orderId, eventId });
            return res.sendStatus(200);
        }
        const result = await (0, paymentWebhook_service_1.processPaymentWebhook)(webhookPayload);
        (0, paymentWebhook_service_1.emitPaymentWebhookSideEffects)(result);
        // -------------------------------------------------------------------------
        // API Dicotech/Zegucom — DESHABILITADA TEMPORALMENTE (código original).
        // Descomentar junto con clientDico en ../config/dicotech.ts
        // -------------------------------------------------------------------------
        /*
        if (
          event.type === "charge.succeeded" &&
          event.transaction.status !== "refunded" &&
          result.processed &&
          result.statusPay === "paid"
        ) {
          // import { clientDico, BRANCHES_DICO } from "../config/dicotech";
          // import { sendEmailMailer } from "../config/nodemailer";
    
          const slcOrder = await prisma.order.findFirst({
            where: { idOrder: orderId },
          });
          const slcSales = await prisma.sales.findMany({
            where: { orderId },
            include: { products: true, shipments: true },
          });
          const slcShipment = await prisma.shipments.findMany({
            where: { orderId },
            orderBy: { idShipment: "asc" },
          });
    
          if (!slcOrder || slcSales.length === 0) return res.sendStatus(200);
    
          const slcBranches = await prisma?.branches?.findMany();
    
          try {
            const providerBranches = slcBranches
              ?.filter((b) => Number(b?.providerId) === 3)
              .reduce(
                (acc, branch) => {
                  acc[branch.name] = branch;
                  return acc;
                },
                {} as Record<string, (typeof slcBranches)[number]>,
              );
    
            const storeIdMap: Record<string, number> = {
              santafe: 34,
              leon2: 30,
            };
    
            const itemsProviderDicotech = await Promise.all(
              slcSales
                .filter((s) => Number(s.products?.providerId) === 3)
                .map(async (s) => {
                  const getNameBranche = BRANCHES_DICO?.find(
                    (bd) => providerBranches?.[bd.name],
                  );
                  const findPriceOrigin =
                    await prisma?.products_providers?.findFirst({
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
                    storeId: storeIdMap[getNameBranche?.name || ""] || 0,
                    idProduct: Number(s?.productId),
                  };
                }),
            );
    
            // Alternativa usando storeId del shipment (sucursal donde compró):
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
              const requests = itemsProviderDicotech.map((item) =>
                clientDico.post("/services/create-purchase", {
                  order: {
                    id: String(slcOrder.idOrder),
                    // store: 4, //Pruebas,
                    store: Number(item?.storeId),
                    items: [item],
                  },
                }),
              );
              const responses = await Promise.all(requests);
              const dataResponses = responses.map((res) => res);
    
              dataResponses.forEach(async (dataRes, index) => {
                if (dataRes?.status === 200) {
                  await prisma.sales.updateMany({
                    where: {
                      orderId: Number(orderId),
                      productId: Number(itemsProviderDicotech[index]?.idProduct),
                    },
                    data: {
                      shipmentId: slcShipment[index]?.idShipment
                        ? Number(slcShipment[index]?.idShipment)
                        : 0,
                      purchaseId:
                        dataRes.data?.response?.data?.purchase_id.toString(),
                      invoiceNumber:
                        dataRes.data?.response?.data?.invoice_number.toString(),
                    },
                  });
    
                  for (const shipment of slcShipment) {
                    if (
                      ["paqueteexpress", "estafeta"].includes(
                        shipment?.shipping_method ?? "",
                      )
                    ) {
                      let uniqueGuia: string | null = null;
                      let exists = true;
                      while (exists) {
                        uniqueGuia = generateNumberFromUUID(10);
                        const resultGuia = await prisma.shipments.findFirst({
                          where: { trackingNumber: uniqueGuia },
                        });
                        if (!resultGuia) exists = false;
                      }
    
                      try {
                        const setTracking = await clientDico?.post(
                          "/services/set-tracking",
                          {
                            orders: [
                              {
                                purchase_id:
                                  dataRes.data.response.data.purchase_id,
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
                          },
                        );
                        if (setTracking?.status === 200) {
                          await prisma.shipments.update({
                            where: { idShipment: Number(shipment?.idShipment) },
                            data: { trackingNumber: uniqueGuia },
                          });
                        }
                      } catch (error) {
                        await sendEmailMailer(
                          JSON.stringify(error),
                          "Ha ocurrido un error en el endpoint de services/set-tracking",
                        );
                      }
                    }
                  }
                } else {
                  await sendEmailMailer(
                    JSON.stringify(dataRes),
                    "Ha ocurrido un error en el endpoint de services/create-purchase",
                  );
                }
              });
            }
          } catch (error: any) {
            console.error(
              "Error en lógica post-transacción con Dicotech:",
              error?.response || error,
            );
          }
        }
        */
        return res.sendStatus(200);
    }
    catch (error) {
        if ((0, webhookRetry_util_1.isRetryableWebhookError)(error)) {
            console.error("[webhook] OpenPay error retryable", error);
            return res.sendStatus(503);
        }
        console.warn("[webhook] OpenPay error no fatal", error);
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
            include: { sales: { include: { shipments: true } } },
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
        const oldShipments = await prismaClient_1.prisma.shipments.findMany({
            where: { orderId: Number(orderId) },
        });
        if (oldShipments.length > 0) {
            await prismaClient_1.prisma.shipments.createMany({
                data: oldShipments.map((shipment) => ({
                    orderId: Number(newOrder.idOrder),
                    groupKey: shipment.groupKey,
                    status: "procesando",
                    createdAt: new Date(),
                    addressId: idAddress == 0 ? shipment.addressId : Number(idAddress),
                    storeId: shipment.storeId,
                    shipping_method: shipment.shipping_method,
                    requireInsurance: shipment.requireInsurance,
                    shippingCost: shipment.shippingCost,
                    insuranceCost: shipment.insuranceCost,
                })),
            });
        }
        else {
            await prismaClient_1.prisma.shipments.create({
                data: {
                    orderId: Number(newOrder.idOrder),
                    status: "procesando",
                    createdAt: new Date(),
                    addressId: idAddress == 0 ? null : Number(idAddress),
                },
            });
        }
        const newSales = await prismaClient_1.prisma.sales.findMany({
            where: { orderId: Number(newOrder.idOrder) },
            orderBy: { idSale: "asc" },
        });
        const newShipments = await prismaClient_1.prisma.shipments.findMany({
            where: { orderId: Number(newOrder.idOrder) },
            orderBy: { idShipment: "asc" },
        });
        const shipmentIdByGroupKey = new Map();
        for (const shipment of newShipments) {
            const groupKey = String(shipment.groupKey ?? "").trim();
            if (groupKey) {
                shipmentIdByGroupKey.set(groupKey, Number(shipment.idShipment));
            }
        }
        if (newSales.length > 0 && newShipments.length > 0) {
            for (const oldSale of oldOrder.sales) {
                const groupKey = String(oldSale.shipments?.groupKey ?? "").trim();
                const newShipmentId = groupKey
                    ? shipmentIdByGroupKey.get(groupKey)
                    : newShipments.length === 1 && newShipments[0]
                        ? Number(newShipments[0].idShipment)
                        : null;
                const newSale = newSales.find((sale) => Number(sale.productId) === Number(oldSale.productId));
                if (!newSale || newShipmentId == null)
                    continue;
                await prismaClient_1.prisma.sales.update({
                    where: { idSale: Number(newSale.idSale) },
                    data: { shipmentId: newShipmentId },
                });
            }
        }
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
        const result = await (0, orderCancellation_service_1.cancelOrderWithRefund)({
            idOrder: Number(idOrder),
            userId: Number(userId),
        });
        return res.status(200).json({
            ok: true,
            message: result.message,
            data: {
                data: {
                    idOrder: result.idOrder,
                    idUser: result.userId,
                    status: "cancelado",
                    refunded: result.refunded,
                },
            },
        });
    }
    catch (error) {
        if (error instanceof orderCancellation_service_1.OrderCancellationError) {
            return res.status(error.statusCode).json({
                ok: false,
                message: error.message,
            });
        }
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
                message: "Completa los datos requeridos para continuar con el pago.",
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
        const { idSale, idShipment, status, idUser } = req.body;
        if (!idSale && !idShipment) {
            return res.status(400).json({
                ok: false,
                message: "Falta idSale o idShipment en el body json",
            });
        }
        if (!status) {
            return res.status(400).json({
                ok: false,
                message: "Falta status en el body json",
            });
        }
        if (idSale) {
            const sale = await prismaClient_1.prisma.sales.findFirst({
                where: { idSale: Number(idSale) },
                include: {
                    order: { select: { userId: true, idOrder: true } },
                    shipments: { select: { idShipment: true } },
                },
            });
            if (!sale) {
                return res.status(404).json({
                    ok: false,
                    message: `Venta #${idSale} no encontrada`,
                });
            }
            await prismaClient_1.prisma.sales.update({
                where: { idSale: Number(idSale) },
                data: { shipStatus: status },
            });
            const targetUserId = Number(sale.order?.userId ?? idUser ?? 0);
            if (targetUserId) {
                (0, socket_handler_1.emitToEvent)(`user-${targetUserId}`, "changeStatusShipment", {
                    idSale: Number(idSale),
                    idShipment: sale.shipmentId ? Number(sale.shipmentId) : null,
                    idOrder: Number(sale.orderId),
                    status,
                });
            }
            return res.status(200).json({
                ok: true,
                message: "Estatus actualizado",
                data: {
                    data: {
                        idSale: Number(idSale),
                        idShipment: sale.shipmentId ? Number(sale.shipmentId) : null,
                        idOrder: Number(sale.orderId),
                        status,
                    },
                },
            });
        }
        const slcShipment = await prismaClient_1.prisma.shipments.findFirst({
            where: {
                idShipment: Number(idShipment),
            },
            include: {
                order: {
                    select: { userId: true },
                },
                sales: { select: { idSale: true } },
            },
        });
        if (!slcShipment) {
            return res.status(400).json({
                ok: false,
                message: "Shipment no encontrado " + idShipment,
            });
        }
        await prismaClient_1.prisma.$transaction([
            prismaClient_1.prisma.shipments.update({
                data: {
                    status,
                    createdAt: new Date(),
                },
                where: {
                    idShipment: Number(idShipment),
                },
            }),
            prismaClient_1.prisma.sales.updateMany({
                where: { shipmentId: Number(idShipment) },
                data: { shipStatus: status },
            }),
        ]);
        const targetUserId = Number(slcShipment?.order?.userId ?? idUser ?? 0);
        if (targetUserId) {
            (0, socket_handler_1.emitToEvent)(`user-${targetUserId}`, "changeStatusShipment", {
                idShipment: Number(slcShipment?.idShipment),
                idOrder: Number(slcShipment?.orderId),
                status,
            });
        }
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
                message: "Completa nombre, correo, teléfono, monto y productos para generar el link.",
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