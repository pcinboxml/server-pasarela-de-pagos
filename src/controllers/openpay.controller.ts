import { Request, Response } from "express";
import { posStatusUrl } from "../services/mercadopagoPosLink.service";
import { prisma } from "../db/prismaClient";
import ApiOpenPay from "../config/openpay";
import { emitEvent, emitToEvent } from "./../socket/socket.handler";
import { querySalesWithStatus } from "../query/sales.query";
import {
  parseBigInts,
  generateNumberFromUUID,
  normalizeStoreId,
  resolveShipmentStoreId,
} from "../services/utils";
import {
  emitPaymentWebhookSideEffects,
  mapOpenPayTransactionToOrderStatus,
  processPaymentWebhook,
  PaymentWebhookInput,
} from "../services/paymentWebhook.service";
import { handleOpenPayLinkPagoWebhook } from "../services/openpayLinkPagoWebhook.service";
import { verifyOpenPayWebhookEvent } from "../services/openpayWebhookVerify.service";
import path from "path";
import crypto from "crypto";
import {
  computePosLinkExpiry,
  formatOpenPayExpiration,
} from "../constants/posLink.constants";
import fs from "fs";
import ejs from "ejs";
import { link_pagos_status, order_pay_method } from "@prisma/client";
import { sdkMp } from "../config/mercadopago";
import { Payment } from "mercadopago";
import {
  cancelOrderWithRefund,
  OrderCancellationError,
  assertCanCancelShipStatusForOrder,
} from "../services/orderCancellation.service";
import { validatePaymentAmount } from "../services/shippingCalculation.service";
import {
  parsePurchaseGroupEntries,
  persistCheckoutSalesAndShipments,
} from "../services/order-shipment.service";
import { rollbackCreatedOrder } from "../utils/order-rollback.util";
import { isRetryableWebhookError } from "../utils/webhookRetry.util";
import CustomRequestI from "../interface/customrequest.interface";
import { validateDicotechStockForCheckoutItems } from "../services/dicotech/stock-validation.service";
import { extractCardLast4 } from "../templates/emailTheme";
import {
  buildOpenPayWebhookEventId,
  shouldProcessWebhookEvent,
} from "../services/webhook-dedup.service";
import { scheduleDebouncedDeliveryEmail } from "../services/delivery-email-debounce.service";
import { maybeCancelOrderWhenAllProductsCancelled } from "../services/order-cancellation.executor";

function resolveOpenPayMethod(event: any): order_pay_method {
  if (event.transaction.method === "card") {
    if (event.transaction.card?.type === "debit") return "tarjeta_de_debito";
    if (event.transaction.card?.type === "credit") return "tarjeta_de_credito";
    return "tarjeta_de_debito";
  }

  if (
    event.transaction.method === "bank_transfer" ||
    event.transaction.method === "bank_account"
  ) {
    return "transferencia_bancaria";
  }

  if (event.transaction.method === "store") {
    return "oxxo";
  }

  return "esperando";
}

function resolveOpenPayCardLast4(event: any): string | null {
  return extractCardLast4(
    event?.transaction?.card?.card_number ??
      event?.transaction?.card?.number ??
      null,
  );
}

function isOfflineOpenPayTransaction(transaction: any) {
  const method = transaction?.method ?? transaction?.payment_method?.type;
  const paymentType = transaction?.payment_method?.type;

  return (
    method === "bank_transfer" ||
    method === "bank_account" ||
    method === "store" ||
    paymentType === "bank_transfer" ||
    paymentType === "bank_account" ||
    paymentType === "store"
  );
}

async function handleOfflinePaymentCreated(event: any, orderId: number) {
  try {
    const slcOrder = await prisma.order.findFirst({
      where: { idOrder: orderId },
    });

    if (!slcOrder) return;

    const slcSales = await prisma.sales.findMany({
      where: { orderId },
    });

    if (!slcSales.length) return;

    const payMethod = resolveOpenPayMethod(event);

    await prisma.order.updateMany({
      where: { idOrder: orderId, status: { not: "paid" } },
      data: {
        pay_method: payMethod,
        status: "payment_pending",
        updatedAt: event.transaction?.operation_date ?? new Date(),
      },
    });

    const shipment = await prisma.shipments.findFirst({
      where: { orderId },
      orderBy: { idShipment: "asc" },
    });

    emitEvent("updateOrder", {
      idUser: Number(slcOrder.userId),
      idOrder: orderId,
      method_pay: payMethod,
      statusPay: "payment_pending",
      statusShip: shipment?.status ?? "procesando",
      totalAmount: Number(slcOrder.totalAmount),
    });
  } catch (error) {
    console.warn("[webhook] Error en pago offline OpenPay (OXXO/transferencia)", {
      orderId,
      error,
    });
  }
}

function resolveAuthenticatedUserId(req: CustomRequestI, bodyUserId: unknown): number | null {
  const authUserId = Number(req.idUser);
  if (!authUserId || Number.isNaN(authUserId)) return null;
  const requested = Number(bodyUserId);
  if (requested && !Number.isNaN(requested) && requested !== authUserId) {
    return null;
  }
  return authUserId;
}

export const generateLinkOpenPay = async (req: CustomRequestI, res: Response) => {
  let createdOrderId: number | null = null;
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

    const amountValidation = await validatePaymentAmount(
      roundedAmount,
      dataProduct,
      dataPurchase,
      userId,
    );

    if (!amountValidation.ok) {
      return res.status(400).json({
        ok: false,
        message: amountValidation.message,
      });
    }

    const trustedPurchase = amountValidation.dataPurchase ?? dataPurchase;
    const trustedProducts = amountValidation.dataProduct ?? dataProduct;

    const newDataPurchase = parsePurchaseGroupEntries(trustedPurchase);

    // Validar stock en Dicotech
    try {
      await validateDicotechStockForCheckoutItems(
        trustedProducts.map((item: any) => ({
          idProduct: Number(item.idProduct),
          idProductExt: item.idProductExt?.toString() ?? null,
          quantity: Number(item.quantity),
          storeId: item.storeId ?? null,
        }))
      );
    } catch (error: any) {
      if (createdOrderId) await rollbackCreatedOrder(createdOrderId);
      return res.status(400).json({
        ok: false,
        message: error.message || "Stock insuficiente en Dicotech",
      });
    }


    const order = await prisma.order.create({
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

    await persistCheckoutSalesAndShipments({
      orderId: Number(order.idOrder),
      userId: Number(userId),
      trustedProducts,
      purchaseGroups: newDataPurchase,
      resolveStoreId: (item) =>
        resolveShipmentStoreId(item, newDataPurchase),
    });

    const slcUser = await prisma.users.findFirst({
        where: {
          idUser: Number(userId),
        },
        include: {
          billing: true,
        },
      });

      if (slcUser) {
        const resp = await ApiOpenPay.post(
          `/${process.env.MERCHANT_ID_OPENPAY}/checkouts`,
          {
            amount: roundedAmount,
            currency: "MXN",
            description: `Pago de orden ${order.idOrder}`,
            order_id: String(order.idOrder),
            send_email: true,
            customer: {
              name: slcUser.name,
              last_name:
                slcUser.lastname == null || slcUser.lastname == ""
                  ? " "
                  : slcUser.lastname,
              phone_number: slcUser?.phone?.toString() || "555555555",
              email: slcUser.email,
            },
            redirect_url: `${process.env.BASE_URL_APP_CLIENT}/estatusPay`,
          },
        );

        if (resp.status >= 200 && resp.status < 300) {
          const data = resp.data;

          const slcAddress = await prisma.shipments.findFirst({
            where: {
              orderId: Number(order.idOrder),
            },
            include: {
              addresses: true,
            },
          });

          emitEvent("newOrder", {
            idUser: Number(userId),
            // idShipment: Number(createShipment?.idShipment),
            idOrder: Number(order.idOrder),
            name: `${slcUser?.name} ${slcUser?.lastname == null ? "" : slcUser.lastname
              }`,
            dataUser: {
              name: slcUser?.name,
              lastName: slcUser?.lastname,
              email: slcUser?.email,
              phone1: slcAddress?.addresses?.phone1 || 0,
              phone2: slcAddress?.addresses?.phone2 || 0,
            },

            method_pay: "esperando",
            products: trustedProducts?.map((item: any) => ({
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
            requiredFactura:
              order.requiredFactura && order.requiredFactura == 1 ? 1 : 0,
            createdAt: new Date(),
            updatedAt: "",
            billing:
              slcUser?.billing && slcUser?.billing?.length > 0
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
                    createdAt:
                      slcUser?.billing?.[0]?.createdAt?.toLocaleString() ||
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

        await rollbackCreatedOrder(Number(order.idOrder));
        return res.status(502).json({
          ok: false,
          message: "OpenPay no devolvió un enlace de pago válido",
        });
      }

    await rollbackCreatedOrder(Number(order.idOrder));
    return res.status(404).json({
      ok: false,
      message: "Usuario no encontrado",
    });
  } catch (error: any) {
    console.log(error);
    if (createdOrderId) {
      await rollbackCreatedOrder(createdOrderId);
    }
    return res.status(500).json({
      ok: false,
      message: "Error interno del servidor",
      error: error.message,
    });
  }
};

export const getDataOrderOpenPay = async (req: CustomRequestI, res: Response) => {
  try {
    const { idTransaction, idOrder } = req.body;
    const authUserId = Number(req.idUser);

    if (!Number.isSafeInteger(authUserId) || authUserId <= 0) {
      return res.status(401).json({
        ok: false,
        message: "Sesión inválida",
      });
    }

    if (!idTransaction) {
      return res.status(400).json({
        ok: false,
        message: "No encontramos la referencia del pago. Regresa desde el resumen de compra.",
      });
    }

    if (idTransaction) {
      if (idOrder) {
        const slcOrder = await prisma.order.findFirst({
          where: {
            idOrder: Number(idOrder),
            userId: authUserId,
          },
        });

        if (!slcOrder) {
          return res
            .status(400)
            .json({ ok: false, message: `Orden ${idOrder} no encontrada` });
        }

        if (slcOrder?.idPreferenceMP) {
          //Pag[o] con Mercado Pago

          const payment = new Payment(sdkMp);

          const respPayment = await payment.get({
            id: idTransaction.toString()!,
          });

          if (respPayment) {
            return res.status(200).json({
              ok: true,
              data: {
                data: respPayment,
              },
            });
          }
        } else {
          const resp = await ApiOpenPay.get(
            `/${process.env.MERCHANT_ID_OPENPAY || ""}/charges/${idTransaction}`,
          );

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
      } else {
        const resp = await ApiOpenPay.get(
          `/${process.env.MERCHANT_ID_OPENPAY || ""}/charges/${idTransaction}`,
        );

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
    } else {
      return res
        .status(400)
        .json({ ok: false, message: "Transaccion no detectada" });
    }
  } catch (error: any) {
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

export const WebhookOpenPay = async (req: Request, res: Response) => {
  try {
    const event = req.body;

    const orderIdRaw = event?.transaction?.order_id;
    if (!event?.transaction || orderIdRaw == null || orderIdRaw === "") {
      return res.sendStatus(200);
    }

    // OpenPay no firma los webhooks: se confirma el cargo directamente con su API
    // y se procesan los datos reales (nunca el body recibido).
    const verification = await verifyOpenPayWebhookEvent(event);
    if (!verification.ok) {
      console.warn("[webhook] OpenPay rechazado", {
        reason: verification.reason,
        type: event?.type,
        orderId: orderIdRaw,
      });
      return res.sendStatus(verification.status);
    }
    event.transaction = verification.transaction;

    // Links de pago / POS: order_id = "ORD-…"
    if (
      typeof orderIdRaw === "string" &&
      String(orderIdRaw).startsWith("ORD")
    ) {
      await handleOpenPayLinkPagoWebhook(event, String(orderIdRaw));
      return res.sendStatus(200);
    }

    const orderId = Number(orderIdRaw);

    if (!orderId || Number.isNaN(orderId)) {
      return res.sendStatus(200);
    }

    const isOfflinePendingCharge =
      event?.type === "charge.created" &&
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

    const orderStatus = mapOpenPayTransactionToOrderStatus(
      event.type,
      event.transaction?.status ?? "",
    );

    if (!orderStatus) {
      return res.sendStatus(200);
    }

    const webhookPayload: PaymentWebhookInput = {
      provider: "openpay",
      orderId,
      payMethod: resolveOpenPayMethod(event),
      orderStatus,
      paymentPlan: event.transaction.payment_plan?.payments ?? null,
      updatedAt: event.transaction.operation_date,
      cardLast4: resolveOpenPayCardLast4(event),
    };

    if (event.type === "charge.succeeded") {
      webhookPayload.paidAmount = Number(event.transaction.amount);
    }

    const eventId = buildOpenPayWebhookEventId(event);
    const shouldProcess = await shouldProcessWebhookEvent({
      gateway: "openpay",
      eventId,
      orderId,
    });
    if (!shouldProcess) {
      console.log("[webhook] OpenPay: evento duplicado omitido", { orderId, eventId });
      return res.sendStatus(200);
    }

    const result = await processPaymentWebhook(webhookPayload);

    emitPaymentWebhookSideEffects(result);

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
  } catch (error) {
    if (isRetryableWebhookError(error)) {
      console.error("[webhook] OpenPay error retryable", error);
      return res.sendStatus(503);
    }
    console.warn("[webhook] OpenPay error no fatal", error);
    return res.sendStatus(200);
  }
};

/**
 * Reconsulta cargos OpenPay por order_id y aplica el mismo flujo del webhook.
 * Útil cuando el webhook no llegó o el server estaba caído (ej. orden queda pending).
 */
export const reconcileOpenPayOrder = async (req: Request, res: Response) => {
  try {
    const idOrder = Number(req.body?.idOrder);
    if (!Number.isFinite(idOrder) || idOrder <= 0) {
      return res.status(400).json({
        ok: false,
        message: "Falta idOrder válido",
      });
    }

    const order = await prisma.order.findFirst({
      where: { idOrder },
    });
    if (!order) {
      return res.status(404).json({
        ok: false,
        message: `Orden ${idOrder} no encontrada`,
      });
    }

    if (String(order.status || "").toLowerCase() === "paid") {
      return res.status(200).json({
        ok: true,
        message: "La orden ya está pagada",
        data: { data: { idOrder, status: "paid", reconciled: false } },
      });
    }

    const merchantId = process.env.MERCHANT_ID_OPENPAY || "";
    const resp = await ApiOpenPay.get(
      `/${merchantId}/charges?order_id=${idOrder}`,
    );
    const charges = Array.isArray(resp.data) ? resp.data : [];
    const charge =
      charges.find(
        (item: { status?: string }) =>
          String(item.status || "").toLowerCase() === "completed",
      ) ?? charges[0];

    if (!charge?.id) {
      return res.status(404).json({
        ok: false,
        message:
          "OpenPay no devolvió cargos para esta orden. Verifica MERCHANT_ID y que el pago use order_id numérico.",
      });
    }

    const chargeStatus = String(charge.status || "").toLowerCase();
    const orderStatus = mapOpenPayTransactionToOrderStatus(
      chargeStatus === "completed" ? "charge.succeeded" : "reconcile",
      chargeStatus,
    );

    if (!orderStatus) {
      return res.status(409).json({
        ok: false,
        message: `El cargo OpenPay está en estatus "${chargeStatus}" y no se puede marcar como pagado.`,
        data: { data: { chargeId: charge.id, chargeStatus } },
      });
    }

    const payMethod = resolveOpenPayMethod({
      transaction: charge,
    });

    const webhookPayload: PaymentWebhookInput = {
      provider: "openpay",
      orderId: idOrder,
      payMethod,
      orderStatus,
      paymentPlan: charge.payment_plan?.payments ?? null,
      updatedAt: charge.operation_date || new Date(),
      paidAmount: Number(charge.amount),
      externalPaymentId: String(charge.id),
      skipAmountCheck: req.body?.force === true,
      cardLast4: resolveOpenPayCardLast4({ transaction: charge }),
    };

    const result = await processPaymentWebhook(webhookPayload);
    emitPaymentWebhookSideEffects(result);

    if (!result.processed) {
      return res.status(409).json({
        ok: false,
        message:
          result.reason === "amount_mismatch"
            ? "El monto de OpenPay no coincide con la orden. Reintenta con force:true si es correcto."
            : `No se aplicó el pago (reason=${result.reason || "unknown"}).`,
        data: { data: result },
      });
    }

    return res.status(200).json({
      ok: true,
      message: "Orden reconciliada con OpenPay",
      data: {
        data: {
          idOrder,
          statusPay: result.statusPay,
          chargeId: charge.id,
          chargeStatus,
          reconciled: true,
        },
      },
    });
  } catch (error: any) {
    console.error("[reconcile] OpenPay error", error);
    return res.status(500).json({
      ok: false,
      message:
        error?.response?.data?.description ||
        error?.message ||
        "No se pudo reconciliar el pago OpenPay",
    });
  }
};

export const retryPaymentOpenPay = async (req: CustomRequestI, res: Response) => {
  try {
    const { orderId, idAddress } = req.body; // El ID de la orden fallida
    // Identidad solo desde JWT (ignorar idUser del body / localStorage).
    const idUser = Number(req.idUser);

    if (!Number.isSafeInteger(idUser) || idUser <= 0) {
      return res.status(401).json({
        ok: false,
        message: "Sesión inválida",
      });
    }

    // Obtienes la orden fallida
    const oldOrder = await prisma.order.findUnique({
      where: { idOrder: Number(orderId) },
      include: { sales: { include: { shipments: true } } },
    });

    if (!oldOrder) {
      return res.status(404).json({
        ok: false,
        message: "Orden no encontrada",
      });
    }

    if (Number(oldOrder.userId) !== idUser) {
      return res.status(403).json({
        ok: false,
        message: "No tienes permiso para reintentar este pago",
      });
    }

    const newOrder = await prisma.order.create({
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
    await prisma.sales.createMany({
      data: oldOrder.sales.map((item: any) => ({
        productId: item.productId,
        orderId: newOrder.idOrder,
        userId: newOrder.userId,
        quantity: item.quantity,
        total: item.total,
        status: "pending",
      })),
    });

    const oldShipments = await prisma.shipments.findMany({
      where: { orderId: Number(orderId) },
    });

    if (oldShipments.length > 0) {
      await prisma.shipments.createMany({
        data: oldShipments.map((shipment) => ({
          orderId: Number(newOrder.idOrder),
          groupKey: shipment.groupKey,
          status: "procesando",
          createdAt: new Date(),
          addressId:
            idAddress == 0 ? shipment.addressId : Number(idAddress),
          storeId: shipment.storeId,
          shipping_method: shipment.shipping_method,
          requireInsurance: shipment.requireInsurance,
          shippingCost: shipment.shippingCost,
          insuranceCost: shipment.insuranceCost,
        })),
      });
    } else {
      await prisma.shipments.create({
        data: {
          orderId: Number(newOrder.idOrder),
          status: "procesando",
          createdAt: new Date(),
          addressId: idAddress == 0 ? null : Number(idAddress),
        },
      });
    }

    const newSales = await prisma.sales.findMany({
      where: { orderId: Number(newOrder.idOrder) },
      orderBy: { idSale: "asc" },
    });
    const newShipments = await prisma.shipments.findMany({
      where: { orderId: Number(newOrder.idOrder) },
      orderBy: { idShipment: "asc" },
    });

    const shipmentIdByGroupKey = new Map<string, number>();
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

        const newSale = newSales.find(
          (sale) => Number(sale.productId) === Number(oldSale.productId),
        );
        if (!newSale || newShipmentId == null) continue;

        await prisma.sales.update({
          where: { idSale: Number(newSale.idSale) },
          data: { shipmentId: newShipmentId },
        });
      }
    }

    // Vuelves a generar el checkout de OpenPay
    const user = await prisma.users.findFirst({
      where: { idUser: Number(idUser) },
    });

    const resp = await ApiOpenPay.post(
      `/${process.env.MERCHANT_ID_OPENPAY}/checkouts`,
      {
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
      },
    );

    if (resp.status === 200) {
      return res.status(200).json({
        ok: true,
        message: "Nuevo link de pago generado correctamente",
        data: { checkout_link: resp.data.checkout_link },
      });
    }
  } catch (error: any) {
    return res.status(500).json({
      ok: false,
      message: "Error al reintentar el pago",
      error: error.message,
    });
  }
};

export const cancelledPaymantOpenPay = async (req: Request, res: Response) => {
  try {
    const { idOrder, userId } = req.body;

    if (!idOrder || !userId) {
      return res.status(400).json({
        ok: false,
        message:
          "Faltan campos por enviar en el body json de cancelledPaypanopenpay",
      });
    }

    const result = await cancelOrderWithRefund({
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
  } catch (error: any) {
    if (error instanceof OrderCancellationError) {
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

export const linkPayOnline = async (req: Request, res: Response) => {
  try {
    const { name, lastname, email, phone, monto, products } = req.body;

    // Validación básica
    if (!name || !email || !phone || !monto || !products) {
      return res.status(400).json({
        ok: false,
        message: "Completa los datos requeridos para continuar con el pago.",
      });
    }

    const amount = Number(monto);
    if (!Number.isFinite(amount) || amount <= 0) {
      return res.status(400).json({
        ok: false,
        message: "El monto del link de pago no es válido.",
      });
    }

    if (!Array.isArray(products) || products.length === 0) {
      return res.status(400).json({
        ok: false,
        message: "Agrega al menos un producto al link de pago.",
      });
    }

    const pasarelaBase = (
      process.env.BASE_URL_PASARELA ||
      process.env.BASE_URL_API_PAGOS ||
      "https://server-pasarela-de-pagos-2e4098db43ab.herokuapp.com"
    ).replace(/\/$/, "");

    /* ============================
       1. CREAR CARGO A NIVEL COMERCIO (CHECKOUT)
    ============================ */
    const referencia = `ORD-${Date.now()}-${crypto.randomBytes(12).toString("hex")}`;
    // Estatus propio de la pasarela (no pcinbox-client).
    const redirectUrl = `${pasarelaBase}/api/v1/views/pos-pago/${referencia}`;

    const respCharge = await ApiOpenPay.post(
      `/${process.env.MERCHANT_ID_OPENPAY}/checkouts`,
      {
        amount,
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
        redirect_url: redirectUrl,
      },
    );

    const checkoutLink = String(respCharge?.data?.checkout_link || "").trim();
    if (!checkoutLink) {
      return res.status(502).json({
        ok: false,
        message: "OpenPay no devolvió un link de checkout. Revisa credenciales/merchant.",
      });
    }

    /* ============================
       2. GUARDAR EN BD (incluye linkOP)
    ============================ */
    const insertRow = await prisma.link_pagos.create({
      data: {
        monto: amount,
        customerId: null,
        description: `Pago de orden ${referencia}`,
        email,
        lastname,
        name,
        referencia,
        status: "payment_pending",
        statusShip: "procesando",
        linkOP: checkoutLink,
        products,
        pay_method: "esperando",
        phone,
        expiredAt: new Date(calcularExpiracion(12)!),
      },
    });

    emitEvent("newOrderInvitacion", {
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

    const htmlLink = `${pasarelaBase}/api/v1/openpay/linkHtmlOnline?idLinkPago=${insertRow?.idLinkPago}&referencia=${encodeURIComponent(referencia)}`;

    return res.status(200).json({
      ok: true,
      link: htmlLink,
      checkoutLink,
      referencia,
      idLinkPago: insertRow?.idLinkPago,
    });
  } catch (error: any) {
    return res.status(500).json({
      ok: false,
      message:
        error?.response?.data?.description ||
        error?.message ||
        "Error interno del servidor",
      error: error.message,
    });
  }
};

export const linkHtmlOnline = async (req: Request, res: Response) => {
  try {
    const { referencia, idLinkPago } = req.query;

    if (!referencia || !idLinkPago) {
      return res.status(400).json({
        ok: false,
        message: "Faltan parametros por enviar",
      });
    }

    const order = await prisma.link_pagos.findFirst({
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

    const pathHtml = path.resolve(
      __dirname,
      "../../src/views/linkPayOnline.ejs",
    );
    if (!fs.existsSync(pathHtml)) {
      throw new Error(`No se encontró la plantilla en: ${pathHtml}`);
    }

    if (!order.linkOP) {
      return res.status(409).send(`<!DOCTYPE html><html lang="es"><body style="font-family:sans-serif;padding:24px">
        <h1>Link de pago no disponible</h1>
        <p>Esta orden no tiene un checkout OpenPay asociado. Genera un link nuevo desde administración.</p>
        <p>Referencia: ${String(order.referencia || "")}</p>
      </body></html>`);
    }

    const total = Array.isArray(order.products)
      ? order.products.reduce(
        (sum: number, p: any) => sum + p.price * p.quantity,
        0,
      )
      : 0;

    const html = await ejs.renderFile(pathHtml, {
      expiratedAt: order?.expiredAt!.toLocaleString(),
      name: `${order.name} ${order.lastname ?? ""}`,
      email: order.email,
      phone: order.phone,
      referencia: order.referencia,
      products: order.products,
      total: total.toLocaleString("es-MX", {
        style: "currency",
        currency: "MXN",
      }),
      link: order.linkOP,
      createdAt: order?.createdAt!.toLocaleString(),
    });

    return res.status(200).send(html);
  } catch (error: any) {
    return res.status(500).json({
      ok: false,
      message: "Error interno del servidor",
      error: error.message,
    });
  }
};

export const retryLinkPayOnline = async (req: Request, res: Response) => {
  try {
    const { idOrder } = req.body;

    if (!idOrder) {
      return res
        .status(400)
        .json({ ok: false, message: "Se requiere el id de la orden" });
    }

    const slcOrder = await prisma.link_pagos.findFirst({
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

    const response = await ApiOpenPay.post(
      `/${process.env.MERCHANT_ID_OPENPAY}/checkouts`,
      {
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

        redirect_url: `${(process.env.BASE_URL_PASARELA || "https://server-pasarela-de-pagos-2e4098db43ab.herokuapp.com").replace(/\/$/, "")}/api/v1/views/pos-pago/${encodeURIComponent(String(idOrder))}`,
      },
    );

    return res.json({
      payment_url: response.data.checkout_link,
    });
  } catch (error: any) {
    // console.log(error);
    return res.status(500).json({
      ok: false,
      error: error.message,
      message: "Error interno del servidor",
    });
  }
};

export const changeStatusShipOrdenInvitado = async (
  req: Request,
  res: Response,
) => {
  try {
    const { idLinkPago, statusShip } = req.body;

    if (!idLinkPago || !statusShip) {
      return res.status(400).json({
        ok: false,
        message: "Falta por agregar el idLinkPago",
      });
    }

    const slcLinkPago = await prisma.link_pagos.findFirst({
      where: {
        idLinkPago: idLinkPago,
      },
    });

    if (slcLinkPago) {
      await prisma.link_pagos.updateMany({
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
  } catch (error: any) {
    return res.status(500).json({
      ok: false,
      message: "Error interno del servidor",
      error: error.message,
    });
  }
};

export const updateStatusShipByOrden = async (req: Request, res: Response) => {
  try {
    const {
      idSale,
      idShipment,
      status,
      idUser,
      skipDeliveryEmail,
      cancelReason,
    } = req.body;
    const shouldSkipEmail =
      skipDeliveryEmail === true ||
      skipDeliveryEmail === "true" ||
      skipDeliveryEmail === 1;
    const isCancelling =
      String(status || "")
        .trim()
        .toLowerCase() === "cancelado";
    const trimmedCancelReason =
      cancelReason != null && String(cancelReason).trim()
        ? String(cancelReason).trim()
        : null;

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

    if (isCancelling && !trimmedCancelReason) {
      return res.status(400).json({
        ok: false,
        message: "El motivo de cancelación es obligatorio",
      });
    }

    if (idSale) {
      const sale = await prisma.sales.findFirst({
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

      const currentShipStatus = String(sale.shipStatus || "")
        .trim()
        .toLowerCase();
      if (
        currentShipStatus === "entregado" ||
        currentShipStatus === "cancelado"
      ) {
        return res.status(409).json({
          ok: false,
          message:
            "No se puede cambiar el estatus: el producto ya está Entregado o Cancelado.",
        });
      }

      if (isCancelling) {
        await assertCanCancelShipStatusForOrder(Number(sale.orderId));
      }

      const statusChangedAt = new Date();

      await prisma.sales.update({
        where: { idSale: Number(idSale) },
        data: { shipStatus: status, statusChangedAt },
      });

      if (isCancelling && trimmedCancelReason) {
        await prisma.order.update({
          where: { idOrder: Number(sale.orderId) },
          data: { cancelReason: trimmedCancelReason, updatedAt: new Date() },
        });
      }

      const targetUserId = Number(sale.order?.userId ?? idUser ?? 0);
      if (targetUserId) {
        emitToEvent(`user-${targetUserId}`, "changeStatusShipment", {
          idSale: Number(idSale),
          idShipment: sale.shipmentId ? Number(sale.shipmentId) : null,
          idOrder: Number(sale.orderId),
          status,
          statusChangedAt: statusChangedAt.toISOString(),
        });
      }

      // Correo automático opcional (admin suele enviar solo con el botón del panel).
      if (!shouldSkipEmail) {
        void scheduleDebouncedDeliveryEmail({
          orderId: Number(sale.orderId),
          status: String(status),
          idSale: Number(idSale),
          idShipment: sale.shipmentId ? Number(sale.shipmentId) : null,
        });
      }

      let orderAutoCancel: Awaited<
        ReturnType<typeof maybeCancelOrderWhenAllProductsCancelled>
      > | null = null;
      if (isCancelling) {
        orderAutoCancel = await maybeCancelOrderWhenAllProductsCancelled(
          Number(sale.orderId),
          trimmedCancelReason,
        );
      }

      return res.status(200).json({
        ok: true,
        message: orderAutoCancel?.cancelled
          ? "Estatus actualizado; orden cancelada y reembolso procesado"
          : "Estatus actualizado",
        data: {
          data: {
            idSale: Number(idSale),
            idShipment: sale.shipmentId ? Number(sale.shipmentId) : null,
            idOrder: Number(sale.orderId),
            status,
            statusChangedAt: statusChangedAt.toISOString(),
            cancelReason: trimmedCancelReason,
            ...(orderAutoCancel
              ? {
                  orderCancelled: orderAutoCancel.cancelled,
                  orderCancelGateway: orderAutoCancel.gateway ?? null,
                  orderCancelReason: orderAutoCancel.reason ?? null,
                  orderCancelError: orderAutoCancel.error ?? null,
                }
              : {}),
          },
        },
      });
    }

    const shipmentIdNum = Number(idShipment);
    const slcShipment = await prisma.shipments.findFirst({
      where: {
        idShipment: shipmentIdNum,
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

    const currentShipmentStatus = String(slcShipment.status || "")
      .trim()
      .toLowerCase();
    if (
      currentShipmentStatus === "entregado" ||
      currentShipmentStatus === "cancelado"
    ) {
      return res.status(409).json({
        ok: false,
        message:
          "No se puede cambiar el estatus: el envío ya está Entregado o Cancelado.",
      });
    }

    const orderIdNum = Number(slcShipment.orderId);

    if (isCancelling) {
      await assertCanCancelShipStatusForOrder(orderIdNum);
    }

    // En admin, sales sin shipmentId se agrupan bajo el primer envío de la orden.
    // Si este es ese envío, también sincronizamos esos productos.
    const siblingShipments = await prisma.shipments.findMany({
      where: { orderId: orderIdNum },
      select: { idShipment: true },
      orderBy: { idShipment: "asc" },
    });
    const isPrimaryShipment =
      siblingShipments.length > 0 &&
      Number(siblingShipments[0]?.idShipment) === shipmentIdNum;

    const salesWhere = isPrimaryShipment
      ? {
          orderId: orderIdNum,
          OR: [{ shipmentId: shipmentIdNum }, { shipmentId: null }],
        }
      : {
          orderId: orderIdNum,
          shipmentId: shipmentIdNum,
        };

    const statusChangedAt = new Date();

    const [, salesUpdate] = await prisma.$transaction([
      prisma.shipments.update({
        data: {
          status,
          lastUpdated: statusChangedAt,
          statusChangedAt,
        },
        where: { idShipment: shipmentIdNum },
      }),
      prisma.sales.updateMany({
        where: salesWhere,
        data: { shipStatus: status, statusChangedAt },
      }),
    ]);

    if (isCancelling && trimmedCancelReason) {
      await prisma.order.update({
        where: { idOrder: orderIdNum },
        data: { cancelReason: trimmedCancelReason, updatedAt: new Date() },
      });
    }

    const updatedSales = await prisma.sales.findMany({
      where: salesWhere,
      select: { idSale: true },
    });
    const updatedSaleIds = updatedSales.map((sale) => Number(sale.idSale));

    const targetUserId = Number(slcShipment?.order?.userId ?? idUser ?? 0);

    if (targetUserId) {
      emitToEvent(`user-${targetUserId}`, "changeStatusShipment", {
        idShipment: shipmentIdNum,
        idOrder: orderIdNum,
        status,
        idSales: updatedSaleIds,
        statusChangedAt: statusChangedAt.toISOString(),
      });
    }

    if (!shouldSkipEmail) {
      void scheduleDebouncedDeliveryEmail({
        orderId: orderIdNum,
        status: String(status),
        idShipment: shipmentIdNum,
      });
    }

    let orderAutoCancel: Awaited<
      ReturnType<typeof maybeCancelOrderWhenAllProductsCancelled>
    > | null = null;
    if (isCancelling) {
      orderAutoCancel = await maybeCancelOrderWhenAllProductsCancelled(
        orderIdNum,
        trimmedCancelReason,
      );
    }

    return res.status(200).json({
      ok: true,
      message: orderAutoCancel?.cancelled
        ? "Estatus actualizado; orden cancelada y reembolso procesado"
        : "Estatus actualizado",
        data: {
          data: {
            idShipment: shipmentIdNum,
            idOrder: orderIdNum,
            status,
            statusChangedAt: statusChangedAt.toISOString(),
            idSales: updatedSaleIds,
            updatedSalesCount: salesUpdate.count,
            cancelReason: trimmedCancelReason,
            ...(orderAutoCancel
              ? {
                  orderCancelled: orderAutoCancel.cancelled,
                  orderCancelGateway: orderAutoCancel.gateway ?? null,
                  orderCancelReason: orderAutoCancel.reason ?? null,
                  orderCancelError: orderAutoCancel.error ?? null,
                }
              : {}),
          },
        },
      });
  } catch (error: any) {
    if (error instanceof OrderCancellationError) {
      return res.status(error.statusCode || 400).json({
        ok: false,
        message: error.message,
      });
    }
    return res.status(400).json({
      ok: false,
      message: error?.message || "Error interno del servidor",
      error: error.message,
    });
  }
};

export const updateStatusPayByOrden = async (req: Request, res: Response) => {
  try {
    const { idOrder, status, idUser } = req.body;

    if (!idOrder || !status || !idUser) {
      return res.status(400).json({
        ok: false,
        message: "Completa nombre, correo, teléfono, monto y productos para generar el link.",
      });
    }

    let slcOrder = await prisma.order.findFirst({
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

    await prisma.order.update({
      where: {
        idOrder: idOrder,
        userId: idUser,
      },
      data: {
        status:
          status == "failed"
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

    let slcSales = await prisma.sales.findMany({
      where: {
        userId: idUser,
        orderId: idOrder,
      },
    });

    if (!slcSales) {
      return res.status(400).json({
        ok: false,
        message:
          "No se encotraron ventas con el orden " +
          idOrder +
          " y con el idUser " +
          idUser,
      });
    }

    await prisma.sales.updateMany({
      where: {
        userId: idUser,
        orderId: idOrder,
      },
      data: {
        status:
          status == "paid"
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

    emitToEvent(String(idUser), "changeStatusPay", {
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
  } catch (error: any) {
    return res.status(500).json({
      ok: false,
      message: "Error interno del servidor",
      error: error.message,
    });
  }
};

const calcularExpiracion = (horas: number) => {
  const date = new Date();
  date.setHours(date.getHours() + horas);
  return date.toISOString().split(".")[0];
};

/**
 * OpenPay solo acepta en la descripción letras, números, espacio y . , - _ @ # (y á é í ó ú ñ).
 * Cualquier otro carácter (: ; / ( ) ¿ ? ! $ % " etc.) hace que rechace el link, así que se adapta.
 */
function sanitizeOpenPayDescription(raw: unknown): string {
  const input = String(raw ?? "");
  let out = "";
  for (const ch of input) {
    if (/[A-Za-z0-9ÁÉÍÓÚáéíóúÑñ .,_@#-]/.test(ch)) {
      out += ch;
    } else if (/[—–]/.test(ch)) {
      out += "-";
    } else {
      const base = ch.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
      out += /^[A-Za-z]$/.test(base) ? base : " ";
    }
  }
  return out.replace(/\s+/g, " ").replace(/\s+,/g, ",").trim().slice(0, 250);
}

/**
 * Link de pago OpenPay para el POS (tarjeta crédito/débito, transferencia y efectivo en tienda,
 * según lo habilitado en el comercio). Solo servidor-a-servidor (X-POS-Internal-Secret).
 * El webhook (order_id "ORD-…") confirma la venta POS vía handleOpenPayLinkPagoWebhook.
 */
export const linkPayPosOpenPay = async (req: Request, res: Response) => {
  try {
    const secret = process.env.POS_INTERNAL_SECRET?.trim();
    const provided = String(req.headers["x-pos-internal-secret"] || "").trim();
    if (
      !secret ||
      provided.length !== secret.length ||
      !crypto.timingSafeEqual(Buffer.from(provided), Buffer.from(secret))
    ) {
      return res.status(403).json({ ok: false, message: "No autorizado" });
    }

    const { name, lastname, email, phone, monto, products, referenciaPos, notes } =
      req.body || {};
    const amount = Math.round(Number(monto) * 100) / 100;
    if (!Number.isFinite(amount) || amount <= 0) {
      return res
        .status(400)
        .json({ ok: false, message: "El monto del link de pago no es válido." });
    }
    if (!Array.isArray(products) || products.length === 0) {
      return res
        .status(400)
        .json({ ok: false, message: "Agrega al menos un producto al link de pago." });
    }
    // Concepto que ve el cliente en OpenPay: las "Notas de la venta" del POS (máx. 250 caracteres).
    // Sin notas: concepto descriptivo con la venta y sus productos (p. ej. "Compra PCinBOX venta 22 - 2 x Mouse, 1 x Teclado").
    const itemsConcept = (products as Array<{ name?: unknown; quantity?: unknown }>)
      .map((p) => `${Math.max(1, Number(p?.quantity) || 1)} x ${String(p?.name || "").trim()}`)
      .filter((s) => !/ x $/.test(s))
      .join(", ");
    const checkoutConcept =
      sanitizeOpenPayDescription(notes) ||
      sanitizeOpenPayDescription(
        `Compra PCinBOX${referenciaPos ? ` venta ${referenciaPos}` : ""}${itemsConcept ? ` - ${itemsConcept}` : ""}`,
      ) ||
      "Compra PCinBOX";

    const pasarelaBase = (
      process.env.BASE_URL_PASARELA ||
      process.env.BASE_URL_API_PAGOS ||
      "https://server-pasarela-de-pagos-2e4098db43ab.herokuapp.com"
    ).replace(/\/$/, "");
    // Sufijo aleatorio: la referencia identifica la página pública de estatus.
    const expiresAt = computePosLinkExpiry();
    const referencia = `ORD-${Date.now()}-${crypto.randomBytes(12).toString("hex")}`;
    const redirectUrl = `${pasarelaBase}/api/v1/views/pos-pago/${referencia}`;
    const customerName = String(name || "").trim() || "Cliente";
    const hasEmail = Boolean(String(email || "").trim());

    // OpenPay exige `customer` con correo. El POS no lo pide, así que sin correo del cliente
    // se usa un correo interno (env o el del cajero) y no se envían avisos por email.
    const customerEmail = hasEmail
      ? String(email).trim()
      : String(
          process.env.OPENPAY_FALLBACK_CUSTOMER_EMAIL ||
            req.body?.fallbackEmail ||
            "",
        ).trim();
    if (!customerEmail) {
      return res.status(400).json({
        ok: false,
        message:
          "OpenPay requiere un correo para generar el link. Define OPENPAY_FALLBACK_CUSTOMER_EMAIL en la pasarela.",
      });
    }

    const respCharge = await ApiOpenPay.post(
      `/${process.env.MERCHANT_ID_OPENPAY}/checkouts`,
      {
        amount,
        currency: "MXN",
        description: checkoutConcept,
        order_id: referencia,
        send_email: hasEmail,
        customer: {
          name: customerName,
          last_name: lastname || null,
          phone_number: phone || null,
          email: customerEmail,
        },
        redirect_url: redirectUrl,
        // Vence a los 15 min: OpenPay mostrará su propio aviso de link vencido.
        expiration_date: formatOpenPayExpiration(expiresAt),
      },
    );

    const checkoutLink = String(respCharge?.data?.checkout_link || "").trim();
    if (!checkoutLink) {
      return res.status(502).json({
        ok: false,
        message: "OpenPay no devolvió un link de checkout. Revisa credenciales/merchant.",
      });
    }

    const row = await prisma.link_pagos.create({
      data: {
        monto: amount,
        description: `Pago POS ${referenciaPos || referencia}`,
        email: hasEmail ? email : null,
        name: customerName,
        lastname: lastname || null,
        referencia,
        status: "payment_pending",
        statusShip: "procesando",
        linkOP: checkoutLink,
        products,
        pay_method: "esperando",
        phone: phone || null,
        expiredAt: expiresAt,
      },
    });

    return res.status(200).json({
      ok: true,
      // Al cliente se le da la pagina de la pasarela (pide el codigo de verificacion y desde ahi
      // lleva al checkout de OpenPay); el checkout directo no se expone.
      link: posStatusUrl(referencia),
      referencia,
      idLinkPago: row.idLinkPago,
      expiredAt: expiresAt,
    });
  } catch (error: any) {
    return res.status(500).json({
      ok: false,
      message:
        error?.response?.data?.description ||
        error?.message ||
        "No se pudo generar el link de pago",
    });
  }
};
