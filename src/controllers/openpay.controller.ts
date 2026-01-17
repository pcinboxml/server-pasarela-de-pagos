import { Request, Response } from "express";
import { prisma } from "../db/prismaClient";
import ApiOpenPay from "../config/openpay";
import { emitEvent } from "./../socket/socket.handler";
import dotenv from "dotenv";
import { querySalesWithStatus } from "../query/sales.query";
import { parseBigInts } from "../services/utils";
import path from "path";
import fs from "fs";
import ejs from "ejs";
import { link_pagos_status } from "@prisma/client";
import puppeteer from "puppeteer-core";
import chromium from "chrome-aws-lambda";
import { sdkMp } from "../config/mercadopago";
import { Payment, PaymentRefund } from "mercadopago";
import clientDicoTech from "./../config/dicotech";

dotenv.config({ path: ".env.prod" });

export const generateLinkOpenPay = async (req: Request, res: Response) => {
  try {
    const {
      userId,
      amount,
      optionEnvio,
      idAddress,
      dataProduct,
      requiredFactura,
      storeId,
    } = req.body;

    const order = await prisma.order.create({
      data: {
        userId: Number(userId),
        totalAmount: amount,
        status: "payment_pending",
        shipping_method: optionEnvio,
        pay_method: "esperando",
        createdAt: new Date(),
        paidAtOxxo: null,
        storeId: storeId ? Number(storeId) : null,
        requiredFactura: requiredFactura == true ? 1 : 0,
      },
    });

    await prisma.sales.createMany({
      data: dataProduct.map((item: any) => ({
        productId: Number(item.idProduct),
        orderId: Number(order.idOrder),
        userId: Number(order.userId),
        quantity: Number(item.quantity),
        total: Number(item.price) * Number(item.quantity),
        status: "pending",
      })),
    });

    const createShipment = await prisma.shipments.create({
      data: {
        orderId: Number(order.idOrder),
        status: "procesando",
        createdAt: new Date(),
        addressId: idAddress == 0 ? null : Number(idAddress),
      },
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
          amount: amount,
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
            phone_number: "555555555",
            email: slcUser.email,
          },
          redirect_url: `${process.env.BASE_URL_APP_CLIENT}/estatusPay`,
          // payment_plan: {
          //   payments: "3,6",
          //   payments_type: "WITHOUT_INTEREST",
          // },
        },
      );

      if (resp.status == 200) {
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
          idShipment: Number(createShipment?.idShipment),
          idOrder: Number(order.idOrder),
          name: `${slcUser?.name} ${
            slcUser?.lastname == null ? "" : slcUser.lastname
          }`,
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
          products: dataProduct?.map((item: any) => ({
            quantity: Number(item.quantity ?? 1),
            description: item.description,
            productName: item.name,
          })),
          totalAmount: amount,
          address:
            idAddress == 0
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
                      slcUser?.billing?.[0]?.createdAt?.toLocaleString() || "",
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
  } catch (error: any) {
    return res.status(500).json({
      ok: false,
      message: "Error interno del servidor",
      error: error.message,
    });
  }
};

export const getDataOrderOpenPay = async (req: Request, res: Response) => {
  try {
    const { idTransaction, idOrder } = req.body;

    if (!idTransaction) {
      return res.status(400).json({
        ok: false,
        message: "Faltan campos por enviar en el body json",
      });
    }

    if (idTransaction) {
      if (idOrder) {
        const slcOrder = await prisma.order.findFirst({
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

// export const WebhookOpenPay = async (req: Request, res: Response) => {
//   try {
//     const event = req.body;

//     const orderId = event?.transaction?.order_id;

//     //Pagos para usuarios invitados.

//     if (typeof orderId === "string" && orderId.startsWith("ORD")) {
//       if (!event.transaction || event.transaction.refund) {
//         return res.sendStatus(200);
//       }

//       const dataOrderInvitacion = await prisma.link_pagos.findFirst({
//         where: {
//           referencia: orderId,
//         },
//       });

//       const products =
//         typeof dataOrderInvitacion?.products === "string"
//           ? JSON.parse(dataOrderInvitacion.products)
//           : (dataOrderInvitacion?.products ?? []);

//       // 🔹 Determinar método de pago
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

//       // 🔹 Mapear status de OpenPay → sistema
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

//       await prisma.$transaction(async (tx) => {
//         // 🔹 Actualizar pago
//         await tx.link_pagos.updateMany({
//           where: { referencia: orderId },
//           data: {
//             status: statusPay,
//             pay_method: payMethod,
//             updatedAt: event.transaction.operation_date,
//           },
//         });

//         // 🔹 Si el pago fue exitoso, actualizar stock
//         if (statusPay === "paid" && dataOrderInvitacion) {
//           const dataNewStock = products.map((product: any) => ({
//             idProduct: Number(product.idProduct),
//             stock: Number(product.quantity),
//           }));

//           for (const product of products) {
//             await tx.products.updateMany({
//               where: {
//                 idProduct: Number(product.idProduct),
//                 stock: { gte: Number(product.quantity) },
//               },
//               data: {
//                 stock: { decrement: Number(product.quantity) },
//               },
//             });
//           }

//           emitEvent("updatedStock", dataNewStock);
//         }

//         // 🔹 Emitir evento de actualización de orden
//         emitEvent("updateOrderInvitacion", {
//           id: Number(dataOrderInvitacion?.idLinkPago),
//           idOrder: dataOrderInvitacion?.referencia,
//           referencia: orderId,
//           dataUser: [
//             {
//               name: dataOrderInvitacion?.name,
//               email: dataOrderInvitacion?.email,
//               phone1: dataOrderInvitacion?.phone,
//               lastName: dataOrderInvitacion?.lastname,
//             },
//           ],
//           products,
//           monto: dataOrderInvitacion?.monto,
//           pay_method: payMethod,
//           statusPay,
//           statusShip: "procesando",
//           updatedAt: event.transaction.operation_date,
//         });
//       });

//       return res.sendStatus(200);
//     } else {
//       //Pagos pra usuarios que existen en el sistema
//       let dataNewStock: any[] = [];

//       // if (!orderId) return res.sendStatus(200);

//       const slcOrder = await prisma.order.findFirst({
//         where: { idOrder: orderId },
//       });

//       if (!slcOrder) return res.sendStatus(200);

//       // 🔒 Idempotencia: no reprocesar órdenes ya pagadas
//       if (slcOrder.status === "paid") {
//         return res.sendStatus(200);
//       }

//       const slcSales = await prisma.sales.findMany({
//         where: { orderId },
//         include: {
//           products: true,
//         },
//       });

//       if (slcSales.length === 0) {
//         return res.sendStatus(200);
//       }

//       // =============================
//       // ✅ PAGO COMPLETADO
//       // =============================
//       if (
//         event.type === "charge.succeeded" &&
//         event.transaction &&
//         !event.transaction.refund &&
//         event.transaction.status === "completed"
//       ) {
//         await prisma.$transaction(async (tx) => {
//           // 1️⃣ Orden
//           await tx.order.update({
//             where: { idOrder: orderId },
//             data: {
//               pay_method: event.transaction.card
//                 ? event.transaction.card.type === "debit"
//                   ? "tarjeta_de_debito"
//                   : "tarjeta_de_credito"
//                 : event.transaction.payment_method?.type === "bank_transfer"
//                   ? "transferencia_bancaria"
//                   : "oxxo",
//               status: "paid",
//               updatedAt: event?.transaction?.creation_date,
//               payment_plan: event?.transaction?.payment_plan?.payments ?? null,
//             },
//           });

//           // 2️⃣ Ventas
//           await tx.sales.updateMany({
//             where: {
//               userId: Number(slcOrder.userId),
//               orderId,
//             },
//             data: { status: "paid" },
//           });

//           // 3️⃣ Stock (CRÍTICO)
//           for (const sale of slcSales) {
//             await tx.products.updateMany({
//               where: {
//                 idProduct: Number(sale.productId),
//                 stock: { gte: Number(sale.quantity) },
//               },
//               data: {
//                 stock: { decrement: Number(sale.quantity) },
//               },
//             });

//             dataNewStock.push({
//               idProduct: Number(sale.productId),
//               stock: Number(sale.quantity),
//             });

//             // if (result.count === 0) {
//             //   throw new Error(
//             //     `Stock insuficiente para el producto ${sale.productId}`
//             //   );
//             // }
//           }

//           // 4️⃣ Carrito
//           const slcCart = await tx.carts.findFirst({
//             where: { userId: slcOrder.userId },
//           });

//           if (slcCart) {
//             await tx.cart_items.updateMany({
//               where: {
//                 carId: slcCart.idCart,
//                 productId: {
//                   in: slcSales.map((s) => Number(s.productId)),
//                 },
//               },
//               data: { active: 0, quantity: 0 },
//             });
//           }

//           // 5️⃣ Envío
//           const slcShipment = await tx.shipments.findFirst({
//             where: { orderId },
//           });

//           await tx.shipments.update({
//             where: { idShipment: slcShipment?.idShipment! },
//             data: { status: "procesando" },
//           });

//           //Codigo para generar compra en caso de que sea en DICOTECH y envio por paqueteria
//           // if (
//           //   slcOrder?.shipping_method == "paqueteexpress" ||
//           //   slcOrder?.shipping_method == "estafeta"
//           // ) {
//           let items = slcSales?.map((sale) => ({
//             code: sale?.products?.idProductExt,
//             quantity: Number(sale?.quantity),
//             price: Number(sale?.products?.price),
//           }));

//           const createPurchase = await clientDicoTech?.post(
//             "/services/create-purchase",
//             {
//               request: {
//                 order: {
//                   id: slcOrder.idOrder?.toString(),
//                   store: Number(slcOrder?.storeId),
//                   items: items,
//                 },
//               },
//             },
//           );
//           if (createPurchase?.status == 200) {
//             const dataPurchase = createPurchase?.data;
//             await prisma?.purchases?.create({
//               data: {
//                 idOrder: Number(slcOrder?.idOrder),
//                 products: slcSales.toString(),
//                 purchaseId: dataPurchase?.purchase_id,
//                 invoiceId: dataPurchase?.invoice_number,
//               },
//             });

//             //Envio por paqueteria paqueteexpress y estafeta
//             if (
//               slcOrder?.shipping_method == "paqueteexpress" ||
//               slcOrder?.shipping_method == "estafeta"
//             ) {
//               const createTracking = await clientDicoTech?.post(
//                 "/services/set-tracking",
//                 {
//                   headers: {
//                     auth: {
//                       user_key: process.env.CLAVE_DICOTECH || "",
//                       password: process.env.PASSWORD_DICOTECH || "",
//                     },
//                   },
//                   request: {
//                     orders: [
//                       {
//                         purchase_id: dataPurchase?.purchase_id,
//                         order_id: slcOrder?.idOrder?.toString(),
//                         global_b64_pdf: "0",
//                         tracking_data: [
//                           {
//                             shipping_id: `PEX-ORD-${slcOrder?.idOrder?.toString()}`,
//                             tracking: `PEX-ORD-${slcOrder?.idOrder?.toString()}`,
//                             base64_pdf: "0",
//                           },
//                         ],
//                       },
//                     ],
//                   },
//                 },
//               );

//               console.log("envio");
//               console.log(createTracking.status);
//               console.log(createTracking?.data);
//             }
//           }
//           //  }

//           emitEvent("updateOrder", {
//             idUser: Number(slcOrder.userId),
//             idShipment: Number(slcShipment?.idShipment),
//             idOrder: Number(slcOrder.idOrder),

//             method_pay: event.transaction.card
//               ? event.transaction.card.type == "debit"
//                 ? "tarjeta_de_debito"
//                 : "tarjeta_de_credito"
//               : event.transaction.payment_method.type == "bank_transfer" ||
//                   event.transaction.payment_method.type == "bank_account"
//                 ? "transferencia_bancaria"
//                 : "oxxo",

//             totalAmount: slcOrder.totalAmount,
//             updatedAt: slcOrder?.updatedAt || "",

//             statusPay:
//               event.transaction.status == "charge_pending" ||
//               event.transaction.status == "in_progress"
//                 ? "payment_pending"
//                 : event.transaction.status == "completed"
//                   ? "paid"
//                   : event.transaction.status == "failed"
//                     ? "rejected"
//                     : event.transaction.status == "cancelled"
//                       ? "cancelled"
//                       : event.transaction.status == "refunded"
//                         ? "refunded"
//                         : event.transaction.status == "chargedback"
//                           ? "charged_back"
//                           : "rejected",
//             statusShip: "procesando",
//           });

//           emitEvent("updatedStock", dataNewStock);
//           // emitEvent("removeProgressPay", {
//           //   idUser: Number(slcOrder?.userId),
//           // });
//           dataNewStock = [];
//         });
//       }

//       // =============================
//       // ⏳ PAGO NO COMPLETADO
//       // =============================
//       else if (
//         event.transaction &&
//         !event.transaction.refund &&
//         event.transaction.status !== "completed"
//       ) {
//         await prisma.$transaction(async (tx) => {
//           const statusPay =
//             event.transaction.status === "charge_pending" ||
//             event.transaction.status === "in_progress"
//               ? "payment_pending"
//               : event.transaction.status === "failed"
//                 ? "rejected"
//                 : event.transaction.status === "cancelled"
//                   ? "cancelled"
//                   : "rejected";

//           await tx.order.update({
//             where: { idOrder: orderId },
//             data: {
//               status: statusPay,
//               updatedAt: event?.transaction?.creation_date,
//             },
//           });

//           await tx.sales.updateMany({
//             where: { orderId },
//             data: {
//               status:
//                 statusPay === "payment_pending"
//                   ? "pending"
//                   : statusPay === "cancelled"
//                     ? "cancelled"
//                     : "failed",
//             },
//           });

//           const slcCart = await tx.carts.findFirst({
//             where: { userId: slcOrder.userId },
//           });

//           if (slcCart) {
//             await tx.cart_items.updateMany({
//               where: {
//                 carId: slcCart.idCart,
//                 productId: {
//                   in: slcSales.map((s) => Number(s.productId)),
//                 },
//               },
//               data: { active: 0, quantity: 0 },
//             });
//             // emitEvent("removeProgressPay", {
//             //   idUser: Number(slcOrder?.userId),
//             // });
//           }

//           // if (
//           //   event?.transaction?.status == "charge_pending" ||
//           //   event?.transaction?.status == "in_progress"
//           // ) {

//           //  }

//           const slcShipment = await tx.shipments.findFirst({
//             where: { orderId },
//           });

//           if (slcShipment) {
//             await tx.shipments.update({
//               where: { idShipment: slcShipment.idShipment },
//               data: {
//                 status:
//                   statusPay === "payment_pending" ? "procesando" : "cancelado",
//               },
//             });
//           }

//           emitEvent("updateOrder", {
//             idUser: Number(slcOrder.userId),
//             idShipment: Number(slcShipment?.idShipment),
//             idOrder: Number(slcOrder.idOrder),

//             method_pay:
//               event.transaction.method == "card"
//                 ? "tarjeta_de_debito"
//                 : event.transaction.method == "bank_account"
//                   ? "transferencia_bancaria"
//                   : "oxxo",

//             totalAmount: slcOrder.totalAmount,
//             updatedAt: slcOrder?.updatedAt || "",

//             statusPay:
//               event.transaction.status == "charge_pending" ||
//               event.transaction.status == "in_progress"
//                 ? "pending"
//                 : event.transaction.status == "completed"
//                   ? "paid"
//                   : event.transaction.status == "failed"
//                     ? "rejected"
//                     : event.transaction.status == "cancelled"
//                       ? "cancelled"
//                       : event.transaction.status == "refunded"
//                         ? "refunded"
//                         : event.transaction.status == "chargedback"
//                           ? "charged_back"
//                           : "rejected",
//             statusShip: "procesando",
//           });
//         });
//       }
//       return res.sendStatus(200);
//     }

//     // return res.sendStatus(200);
//   } catch (error: any) {
//     console.error("Webhook OpenPay error:", error.message);
//     return res.sendStatus(200); // OpenPay NO debe reintentar
//   }
// };

export const WebhookOpenPay = async (req: Request, res: Response) => {
  try {
    const event = req.body;
    const orderId = event?.transaction?.order_id;

    // =============================
    // PAGOS PARA INVITADOS
    // =============================
    if (typeof orderId === "string" && orderId.startsWith("ORD")) {
      if (!event.transaction || event.transaction.refund)
        return res.sendStatus(200);

      const dataOrderInvitacion = await prisma.link_pagos.findFirst({
        where: { referencia: orderId },
      });

      if (!dataOrderInvitacion) return res.sendStatus(200);

      const products =
        typeof dataOrderInvitacion?.products === "string"
          ? JSON.parse(dataOrderInvitacion.products)
          : (dataOrderInvitacion?.products ?? []);

      // Método de pago
      const payMethod = event.transaction.card
        ? event.transaction.card.type === "debit"
          ? "tarjeta_de_debito"
          : "tarjeta_de_credito"
        : event.transaction.payment_method?.type === "bank_transfer" ||
            event.transaction.payment_method?.type === "bank_account"
          ? "transferencia_bancaria"
          : event.transaction.payment_method?.type === "store"
            ? "oxxo"
            : "esperando";

      // Mapear status
      let statusPay: link_pagos_status;
      switch (event.type) {
        case "charge.created":
          statusPay = "payment_pending";
          break;
        case "charge.succeeded":
          statusPay = "paid";
          break;
        case "charge.failed":
          statusPay = "failed";
          break;
        case "charge.cancelled":
          statusPay = "cancelled";
          break;
        default:
          statusPay = "payment_pending";
      }

      // =============================
      // TRANSACCIÓN SOLO BD
      // =============================
      await prisma.$transaction(async (tx) => {
        await tx.link_pagos.updateMany({
          where: { referencia: orderId },
          data: {
            status: statusPay,
            pay_method: payMethod,
            updatedAt: event.transaction.operation_date,
          },
        });

        if (statusPay === "paid") {
          // Actualizar stock
          for (const product of products) {
            await tx.products.updateMany({
              where: {
                idProduct: Number(product.idProduct),
                stock: { gte: Number(product.quantity) },
              },
              data: { stock: { decrement: Number(product.quantity) } },
            });
          }
        }
      });

      // =============================
      // EMITS FUERA DE TRANSACCIÓN
      // =============================
      if (statusPay === "paid") {
        const dataNewStock = products.map((p: any) => ({
          idProduct: Number(p.idProduct),
          stock: Number(p.quantity),
        }));
        emitEvent("updatedStock", dataNewStock);
      }

      emitEvent("updateOrderInvitacion", {
        id: Number(dataOrderInvitacion?.idLinkPago),
        idOrder: dataOrderInvitacion?.referencia,
        referencia: orderId,
        dataUser: [
          {
            name: dataOrderInvitacion?.name,
            email: dataOrderInvitacion?.email,
            phone1: dataOrderInvitacion?.phone,
            lastName: dataOrderInvitacion?.lastname,
          },
        ],
        products,
        monto: dataOrderInvitacion?.monto,
        pay_method: payMethod,
        statusPay,
        statusShip: "procesando",
        updatedAt: event.transaction.operation_date,
      });

      return res.sendStatus(200);
    }

    // =============================
    // PAGOS PARA USUARIOS EXISTENTES
    // =============================
    let dataNewStock: any[] = [];

    const slcOrder = await prisma.order.findFirst({
      where: { idOrder: orderId },
    });
    if (!slcOrder || slcOrder.status === "paid") return res.sendStatus(200);

    const slcSales = await prisma.sales.findMany({
      where: { orderId },
      include: { products: true },
    });
    if (slcSales.length === 0) return res.sendStatus(200);

    // =============================
    // TRANSACCIÓN SOLO BD
    // =============================
    let slcShipment: any = null;
    await prisma.$transaction(async (tx) => {
      // Orden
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
          status:
            event.transaction.status === "completed"
              ? "paid"
              : event.transaction.status == "failed" ||
                  event.transaction.status == "rejected"
                ? "rejected"
                : event.transaction.status == "cancelled"
                  ? "cancelled"
                  : event.transaction.status == "pending" ||
                      event.transaction.status == "payment_pending"
                    ? "payment_pending"
                    : event.transaction.status == "charged_back"
                      ? "charged_back"
                      : event.transaction.status == "refunded"
                        ? "refunded"
                        : "rejected",
          updatedAt: event?.transaction?.creation_date,
          payment_plan: event?.transaction?.payment_plan?.payments ?? null,
        },
      });

      // Ventas
      await tx.sales.updateMany({
        where: { orderId, userId: Number(slcOrder.userId) },
        data: {
          status:
            event.transaction.status === "completed"
              ? "paid"
              : event.transaction.status == "failed" ||
                  event.transaction.status == "rejected"
                ? "failed"
                : event.transaction.status == "cancelled"
                  ? "cancelled"
                  : event.transaction.status == "pending" ||
                      event.transaction.status == "payment_pending"
                    ? "pending"
                    : event.transaction.status == "charged_back"
                      ? "failed"
                      : event.transaction.status == "refunded"
                        ? "failed"
                        : "failed",
        },
      });

      if (event.transaction.status == "paid") {
        // Stock
        for (const sale of slcSales) {
          await tx.products.updateMany({
            where: {
              idProduct: Number(sale.productId),
              stock: { gte: Number(sale.quantity) },
            },
            data: { stock: { decrement: Number(sale.quantity) } },
          });

          await dataNewStock.push({
            idProduct: Number(sale.productId),
            stock: Number(sale.quantity),
          });
        }

        const listBranches = await prisma.branches.findMany({
          where: {
            providerId: Number(slcSales),
          },
        });
      }

      // Carrito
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

      // Envío
      slcShipment = await tx.shipments.findFirst({ where: { orderId } });
      if (slcShipment) {
        await tx.shipments.update({
          where: { idShipment: slcShipment.idShipment },
          data: { status: "procesando" },
        });
      }
    });

    // =============================
    // Llamadas externas FUERA DE LA TRANSACCIÓN
    // =============================
    if (event.transaction.status == "paid") {
      try {
        const itemsProviderDicotech = slcSales
          .filter(
            (salefilter) => Number(salefilter?.products?.providerId) === 3,
          )
          .map((sale) => ({
            code: sale.products?.idProductExt,
            quantity: Number(sale.quantity),
            price: Number(sale.products?.price),
          }));

        if (itemsProviderDicotech?.length > 0) {
          const createPurchase = await clientDicoTech?.post(
            "/services/create-purchase",
            {
              request: {
                order: {
                  id: slcOrder.idOrder.toString(),
                  store: Number(slcOrder.storeId),
                  items: itemsProviderDicotech,
                },
              },
            },
          );

          if (createPurchase?.status === 200) {
            const dataPurchase = createPurchase.data;
            await prisma.purchases.create({
              data: {
                idOrder: Number(slcOrder.idOrder),
                products: JSON.stringify(slcSales),
                purchaseId: dataPurchase.purchase_id,
                invoiceId: dataPurchase.invoice_number,
              },
            });

            if (
              ["paqueteexpress", "estafeta"].includes(slcOrder.shipping_method!)
            ) {
              await clientDicoTech?.post("/services/set-tracking", {
                headers: {
                  auth: {
                    user_key: process.env.CLAVE_DICOTECH!,
                    password: process.env.PASSWORD_DICOTECH!,
                  },
                },
                request: {
                  orders: [
                    {
                      purchase_id: dataPurchase.purchase_id,
                      order_id: slcOrder.idOrder.toString(),
                      tracking_data: [
                        {
                          shipping_id: `PEX-ORD-${slcOrder.idOrder}`,
                          tracking: `PEX-ORD-${slcOrder.idOrder}`,
                          base64_pdf: "0",
                        },
                      ],
                    },
                  ],
                },
              });
            }
          }
        }
      } catch (error) {
        console.error("Error Dicotech:", error);
      }
    }

    // =============================
    // EMITS FUERA DE TRANSACCIÓN
    // =============================
    emitEvent("updateOrder", {
      idUser: Number(slcOrder.userId),
      idShipment: Number(slcShipment?.idShipment),
      idOrder: Number(slcOrder.idOrder),
      method_pay: slcOrder.pay_method,
      totalAmount: slcOrder.totalAmount,
      statusPay: "paid",
      statusShip: "procesando",
    });

    emitEvent("updatedStock", dataNewStock);

    return res.sendStatus(200);
  } catch (error) {
    console.error("Webhook OpenPay error:", error);
    return res.sendStatus(200);
  }
};

export const retryPaymentOpenPay = async (req: Request, res: Response) => {
  try {
    const { orderId, idUser, idAddress } = req.body; // El ID de la orden fallida

    // Obtienes la orden fallida
    const oldOrder = await prisma.order.findUnique({
      where: { idOrder: Number(orderId) },
      include: { sales: true },
    });

    if (!oldOrder) {
      return res.status(404).json({
        ok: false,
        message: "Orden no encontrada",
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

    await prisma.shipments.create({
      data: {
        orderId: Number(newOrder.idOrder),
        status: "procesando",
        createdAt: new Date(),
        addressId: idAddress == 0 ? null : Number(idAddress),
      },
    });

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

    const slcOrder = await prisma.order.findUnique({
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

      const payment = new Payment(sdkMp);

      const result = await payment.get({ id: slcOrder?.idPayMP?.toString() });

      if (!result) {
        return res
          .status(400)
          .json({ ok: false, message: "Pago no encontrado" });
      }
      const paymentId = slcOrder?.idPayMP?.toString();

      const refunded = new PaymentRefund(sdkMp);

      const refundedMP = await refunded.create({
        payment_id: paymentId?.toString()!,
      });

      if (!refundedMP) {
        return res.status(400).json({
          ok: false,
          message:
            "No se pudo procesar la cancelación del pago, comuniquese con PCinBOX",
        });
      }

      const slcSales = await prisma.sales.findMany({
        where: {
          orderId: idOrder,
        },
      });

      await prisma.order.update({
        where: { idOrder: Number(idOrder) },
        data: {
          status: "cancelled",
          updatedAt: new Date(),
        },
      });

      await prisma.sales.updateMany({
        data: {
          status: "cancelled",
        },
        where: {
          userId: Number(userId),
          orderId: Number(idOrder),
          idSale: { in: slcSales.map((s) => Number(s.idSale)) },
        },
      });

      const slcShipment = await prisma.shipments.findMany({
        where: {
          orderId: Number(idOrder),
        },
      });

      await prisma.shipments.updateMany({
        data: {
          status: "cancelado",
          createdAt: new Date(),
        },
        where: {
          idShipment: {
            in: slcShipment.map((s) => Number(s.idShipment)),
          },
          orderId: Number(idOrder),
        },
      });

      emitEvent("cancelledCompra", {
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
    } else {
      if (
        slcOrder.pay_method == "tarjeta_de_credito" ||
        slcOrder.pay_method == "tarjeta_de_debito"
      ) {
        const resp = await ApiOpenPay.get(
          `/${process.env.MERCHANT_ID_OPENPAY}/charges?order_id=${idOrder}`,
        );

        if (resp.status == 200) {
          const transactionId = resp.data[0]?.id;

          const refund = await ApiOpenPay.post(
            `/${process.env.MERCHANT_ID_OPENPAY}/charges/${transactionId}/refund`,
            {
              description: "Reembolso solicitado por el cliente",
            },
          );

          if (refund.status == 200) {
            const slcSales = await prisma.sales.findMany({
              where: {
                orderId: idOrder,
              },
            });

            await prisma.order.update({
              where: { idOrder: Number(idOrder) },
              data: {
                status: "cancelled",
                updatedAt: new Date(),
              },
            });

            await prisma.sales.updateMany({
              data: {
                status: "cancelled",
              },
              where: {
                userId: Number(userId),
                orderId: Number(idOrder),
                idSale: { in: slcSales.map((s) => Number(s.idSale)) },
              },
            });

            const slcShipment = await prisma.shipments.findMany({
              where: {
                orderId: Number(idOrder),
              },
            });

            await prisma.shipments.updateMany({
              data: {
                status: "cancelado",
                createdAt: new Date(),
              },
              where: {
                idShipment: {
                  in: slcShipment.map((s) => Number(s.idShipment)),
                },
                orderId: Number(idOrder),
              },
            });

            // const history = await prisma.$queryRawUnsafe(
            //   querySalesWithStatus(userId)
            // );

            emitEvent("cancelledCompra", {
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
        }
      } else {
        const slcSales = await prisma.sales.findMany({
          where: {
            orderId: idOrder,
          },
        });

        await prisma.order.update({
          where: { idOrder: Number(idOrder) },
          data: {
            status: "cancelled",
            updatedAt: new Date(),
          },
        });

        await prisma.sales.updateMany({
          data: {
            status: "cancelled",
          },
          where: {
            userId: Number(userId),
            orderId: Number(idOrder),
            idSale: { in: slcSales.map((s) => Number(s.idSale)) },
          },
        });

        const slcShipment = await prisma.shipments.findMany({
          where: {
            orderId: Number(idOrder),
          },
        });

        await prisma.shipments.updateMany({
          data: {
            status: "cancelado",
            createdAt: new Date(),
          },
          where: {
            idShipment: { in: slcShipment.map((s) => Number(s.idShipment)) },
            orderId: Number(idOrder),
          },
        });

        // const history = await prisma.$queryRawUnsafe(
        //   querySalesWithStatus(userId)
        // );

        emitEvent("cancelledCompra", {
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
    }
  } catch (error: any) {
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
        message: "Faltan campos por enviar",
      });
    }

    /* ============================
       1. CREAR CARGO A NIVEL COMERCIO (CHECKOUT)
    ============================ */
    const referencia = `ORD-${Date.now()}`;

    const respCharge = await ApiOpenPay.post(
      `/${process.env.MERCHANT_ID_OPENPAY}/checkouts`,
      {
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
      },
    );

    const linkPago = respCharge.data.checkout_link;

    /* ============================
       2. GUARDAR EN BD
    ============================ */
    const insertRow = await prisma.link_pagos.create({
      data: {
        monto: Number(monto),
        chargeId: respCharge.data.id,
        customerId: null, // no es necesario
        description: `Pago de orden ${referencia}`,
        email,
        lastname,
        name,
        referencia,
        status: "payment_pending",
        statusShip: "procesando",
        linkPago,
        products,
        pay_method: "esperando",
        phone,
        expiredAt: new Date(calcularExpiracion(12)!),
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

    // return res.send(pdfBuffer);
    return res.status(200).json({
      ok: true,
      link: `https://server-pasarela-de-pagos-2e4098db43ab.herokuapp.com/api/v1/openpay/linkHtmlOnline?idLinkPago=${insertRow?.idLinkPago}&referencia=${referencia}`,
    });
  } catch (error: any) {
    return res.status(500).json({
      ok: false,
      message: "Error interno del servidor",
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
      link: order?.linkPago,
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

    await prisma.link_pagos.updateMany({
      where: {
        referencia: idOrder,
      },
      data: {
        newReferencia: `${idOrder}${timestamp}`,
      },
    });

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

        redirect_url: `https://server-pasarela-de-pagos-2e4098db43ab.herokuapp.com/api/v1/views/estatusPay`,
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

const calcularExpiracion = (horas: number) => {
  const date = new Date();
  date.setHours(date.getHours() + horas);
  return date.toISOString().split(".")[0];
};
