import { Request, Response } from "express";
import { Preference, Payment, MerchantOrder } from "mercadopago";
import { prisma } from "../db/prismaClient";
import dotenv from "dotenv";
import { DateTime } from "luxon";
import { emitEvent } from "./../socket/socket.handler";
import { sdkMp } from "../config/mercadopago";
import crypto from "crypto";
import { PreferenceI } from "../interface/mp.interface";

dotenv.config({ path: ".env.prod" });

export const preferencePago = async (req: Request, res: Response) => {
  const {
    dataProduct,
    userId,
    totalAmount,
    shipping_method,
    requiredFactura,
    idAddress,
  } = req.body;

  if (!dataProduct || !userId || !totalAmount || !shipping_method) {
    return res
      .status(400)
      .json({ ok: false, message: "Faltan campos por enviar" });
  }

  try {
    const response = await new Preference(sdkMp).create({
      body: {
        items: dataProduct.map((product: any) => ({
          id: String(product?.idProduct),
          title: product?.name,
          quantity: Number(product?.quantity),
          unit_price: Number(product?.price),
        })),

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

        // back_urls: {
        //   success: `${`https://58d674bf5d2d.ngrok-free.app`}/api/v1/views/estatusMP`,
        //   failure: `${`https://58d674bf5d2d.ngrok-free.app`}/api/v1/views/estatusMP`,
        //   pending: `${`https://58d674bf5d2d.ngrok-free.app`}/api/v1/views/estatusMP`,
        // },

        redirect_urls: {
          success: `${`https://58d674bf5d2d.ngrok-free.app`}/api/v1/views/estatusMP`,
          failure: `${`https://58d674bf5d2d.ngrok-free.app`}/api/v1/views/estatusMP`,
          pending: `${`https://58d674bf5d2d.ngrok-free.app`}/api/v1/views/estatusMP`,
        },
      },
    });

    if (response) {
      const order = await prisma.order.create({
        data: {
          userId: Number(userId),
          totalAmount: totalAmount,
          status: "payment_pending",
          shipping_method: shipping_method,
          //shipping_method: "sucursal",
          pay_method: "esperando",
          createdAt: new Date(),
          paidAtOxxo: null,
          //requiredFactura: 0,
          requiredFactura: requiredFactura == true ? 1 : 0,
          idMP: response?.id || "",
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
      await prisma.shipments.create({
        data: {
          orderId: Number(order.idOrder),
          status: "procesando",
          createdAt: new Date(),
          addressId: idAddress == 0 ? null : Number(idAddress),
        },
      });

      return res.status(200).json({
        data: response,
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

export const webHookMP = async (req: Request, res: Response) => {
  try {
    //  const xSignature = req.headers['x-signature']
    // const xRequestId = req.headers['x-request-id']
    const event = req.body;

    // const dataID = req.body.data?.id || req.query['data.id'] // ID del pago, de la orden comercial o del reclamo.

    // if (!xSignature || !xRequestId || !dataID) {
    //   console.warn('Incomplete webhook data', {
    //     hasSignature: !!xSignature,
    //     hasRequestId: !!xRequestId,
    //     hasDataId: !!dataID,
    //   })

    //   return res.status(400).send('Invalid request')
    // }

    // const secret = process.env.MP_CLIENT_SECRET_WEBHOOK || ""

    // // Generate the manifest string
    // const manifest = `id:${dataID};request-id:${xRequestId};ts:${ts};`

    // // Create an HMAC signature
    // const hmac = crypto.createHmac('sha256', secret)
    // hmac.update(manifest)

    // // Obtain the hash result as a hexadecimal string
    // const calculatedHash = hmac.digest('hex')

    // if (calculatedHash !== hash) {
    //   console.warn('HMAC verification failed', {
    //     calculatedHash,
    //     receivedHash: hash,
    //   })

    //   return res.status(400).send('Invalid signature')
    // }

    console.log(event);

    // const payment = new Payment(sdkMp);
    // const merchantOrder = new MerchantOrder(sdkMp);

    // const respMerchantOrder = await merchantOrder.get({
    //   merchantOrderId: event.id,
    // });
    // if (respMerchantOrder) {
    //   const listPayments = respMerchantOrder.payments;

    //   if (listPayments && listPayments.length > 0) {
    //     const respPayment = await payment.get({ id: listPayments[0]?.id! });
    //     console.log(respPayment);
    //   }
    // }
    // const respPayment = await payment.get({id: event.id});
    //  console.log(respPayment)
    // if (event.type == "payment") {
    //   try {
    //     const respPayment = await payment.get({ id: event.data.id });
    //     if (respPayment.payment_method_id == "account_money") {
    //       //Saldo de la cuenta
    //     } else if (respPayment.payment_method_id == "credit_card") {
    //       //Tarjetas de credito
    //     }

    //    // console.log(respPayment);
    //   } catch (errorPayment: any) {
    //     console.log("error en el proceso de pago");
    //     console.log(errorPayment.message);
    //   }
    // }

    // console.log("Evento recibido de Mercado Pago:", req.body);

    res.status(200).send("OK");
  } catch (error: any) {
    console.error(error);
    res.status(500).send("Error interno");
  }
};

export const getPaymentById = async (req: Request, res: Response) => {
  try {
    const { idPayment, preferenceId } = req.query;

    if (!idPayment || !preferenceId) {
      return res
        .status(400)
        .json({ ok: false, message: "Falta la prop idPayment" });
    }

    const payment = new Payment(sdkMp);

    const respPayment = await payment.get({ id: idPayment.toString() });

    const slcOrden = await prisma.order.findFirst({
      where: {
        idMP: preferenceId.toString() || "",
      },
    });

    if (respPayment && slcOrden) {
      return res.status(200).json({
        idOrden: Number(slcOrden.idOrder),
        ...respPayment,
      });
    }
  } catch (error: any) {
    console.log(error);
    return res.status(500).json({
      ok: false,
      message: "Error interno del servidor",
      error: error.message,
    });
  }
};

// export const payMP = async (req: Request, res: Response) => {
//   const { dataProduct, userId, totalAmount, shipping_method, idAddress } =
//     req.body;

//   try {
//     if (!dataProduct || !userId || !totalAmount) {
//       return res.status(400).json({
//         ok: false,
//         message: "Faltan campos por enviar en el body",
//       });
//     }

//     const slcUser = await prisma.users.findFirst({
//       where: { idUser: Number(userId) },
//     });

//     if (!slcUser) {
//       return res.status(404).json({
//         ok: false,
//         message: "Usuario no encontrado",
//       });
//     }

//     const order = await prisma.order.create({
//       data: {
//         createdAt: fechaLocal.toISO(),
//         status: "payment_pending",
//         pay_method: "mercadopago",
//         shipping_method: shipping_method,
//         totalAmount: totalAmount,
//         userId,
//       },
//     });

//     if (order) {
//       await prisma.sales.createMany({
//         data: dataProduct.map((item: any) => ({
//           productId: Number(item.idProduct),
//           orderId: Number(order.idOrder),
//           userId: Number(order.userId),
//           quantity: Number(item.quantity),
//           total: Number(item.price) * Number(item.quantity),
//           status: "pending",
//         })),
//       });

//       const createShipment = await prisma.shipments.create({
//         data: {
//           orderId: Number(order.idOrder),
//           status: "procesando",
//           createdAt: new Date(),
//           addressId: idAddress == 0 ? null : Number(idAddress),
//         },
//       });

//       const preference = {
//         items: dataProduct.map((item: any) => ({
//           id: Number(item.idProduct),
//           title: item.name,
//           unit_price: Number(item.price),
//           quantity: Number(item.quantity),
//         })),
//         metadata: {
//           userId: userId,
//           totalAmount: totalAmount,
//           shipping_method: shipping_method,
//           idOrder: order.idOrder,
//         },

//         back_urls: {
//           success: `https://server-pasarela-de-pagos-2e4098db43ab.herokuapp.com/api/v1/views/successMP?idOrder=${
//             order.idOrder
//           }&date=${encodeURIComponent(
//             new Date().toISOString()
//           )}&totalAmount=${totalAmount}`,
//         },
//         auto_return: "approved",
//         notification_url:
//           "https://server-pasarela-de-pagos-2e4098db43ab.herokuapp.com/api/v1/mercadopago/webhook",
//       };

//       const pre = new Preference({
//         accessToken: process.env.MERCADOPAGO_ACCESS_TOKEN || "",
//       });

//       const response = await pre.create({
//         body: preference,
//       });

//       const slcAddress = await prisma.shipments.findFirst({
//         where: {
//           orderId: Number(order.idOrder),
//         },
//         include: {
//           addresses: true,
//         },
//       });

//       emitEvent("newOrder", {
//         idUser: Number(order.userId),
//         idShipment: Number(createShipment?.idShipment),
//         idOrder: Number(order.idOrder),
//         name: `${slcUser?.name} ${
//           slcUser?.lastname == null ? "" : slcUser.lastname
//         }`,
//         method_pay: "mercadopago",
//         products: dataProduct?.map((item: any) => ({
//           quantity: Number(item.quantity ?? 1),
//           description: item.description,
//           productName: item.name,
//         })),
//         totalAmount: totalAmount,
//         address:
//           idAddress == 0
//             ? ""
//             : [
//                 {
//                   city: slcAddress?.addresses?.city,
//                   noExt: slcAddress?.addresses?.noExt,
//                   noInt: slcAddress?.addresses?.noInt,
//                   state: slcAddress?.addresses?.state,
//                   street: slcAddress?.addresses?.street,
//                   cologne: slcAddress?.addresses?.cologne,
//                   country: "México",
//                 },
//               ],
//         statusPay: "payment_pending",
//         statusShip: "procesando",
//       });

//       return res.status(200).json({
//         ok: true,
//         message: "OK!",
//         id: response.id,
//         init_point: response.init_point,
//         sandbox_init_point: response.sandbox_init_point,
//       });
//     }
//   } catch (error: any) {
//     return res.status(500).json({
//       ok: false,
//       message: "Error interno del servidor",
//       error: error.message,
//     });
//   }
// };

// export const webhook = async (req: Request, res: Response) => {
//   try {
//     const { type, data } = req.body;
//     const topic = type || req.query.topic;

//     if (topic === "payment") {
//       const paymentId = data?.id || req.query.id;

//       const payment = new Payment({
//         accessToken: process.env.MERCADOPAGO_ACCESS_TOKEN || "",
//       });

//       const paymentInfo = await payment.get({ id: paymentId });

//       if (paymentInfo) {
//         // console.log("Payment, status", paymentInfo.status); //approved, pending, rejected, cancelled, refunded, charged_back

//         const order = await prisma.order.update({
//           data: {
//             status:
//               paymentInfo.status == "approved"
//                 ? "paid"
//                 : paymentInfo.status == "pending"
//                 ? "payment_pending"
//                 : paymentInfo.status == "rejected"
//                 ? "rejected"
//                 : paymentInfo.status == "cancelled"
//                 ? "cancelled"
//                 : paymentInfo.status == "refunded"
//                 ? "refunded"
//                 : paymentInfo.status == "charged_back"
//                 ? "charged_back"
//                 : "charged_back",
//             updatedAt: fechaLocal.toISO(),
//           },
//           where: {
//             userId: Number(paymentInfo.metadata.userId),
//             idOrder: Number(paymentInfo.metadata.idOrder),
//           },
//         });

//         if (order) {
//           const slcSales = await prisma.sales.findMany({
//             where: {
//               orderId: Number(paymentInfo.metadata.idOrder),
//               userId: Number(paymentInfo.metadata.userId),
//             },
//           });

//           if (slcSales) {
//             await prisma.sales.updateMany({
//               data: {
//                 status:
//                   paymentInfo.status == "approved"
//                     ? "paid"
//                     : paymentInfo.status == "pending"
//                     ? "pending"
//                     : paymentInfo.status == "rejected"
//                     ? "failed"
//                     : paymentInfo.status == "cancelled"
//                     ? "cancelled"
//                     : paymentInfo.status == "refunded"
//                     ? "failed"
//                     : paymentInfo.status == "charged_back"
//                     ? "failed"
//                     : "failed",
//               },
//               where: {
//                 orderId: Number(paymentInfo.metadata.idOrder),
//                 userId: Number(paymentInfo.metadata.userId),
//                 idSale: { in: slcSales.map((s) => Number(s.idSale)) },
//               },
//             });

//             if (paymentInfo.status != "approved") {
//               const slcShipment = await prisma.shipments.findMany({
//                 where: {
//                   orderId: Number(paymentInfo.metadata.idOrder),
//                 },
//               });

//               await prisma.shipments.updateMany({
//                 data: {
//                   status: "cancelado",
//                   createdAt: new Date(),
//                 },
//                 where: {
//                   idShipment: {
//                     in: slcShipment.map((s) => Number(s.idShipment)),
//                   },
//                   orderId: Number(paymentInfo.metadata.idOrder),
//                 },
//               });
//             }

//             emitEvent("paidMP", {
//               idOrder: Number(paymentInfo.metadata.idOrder),
//               idUser: Number(paymentInfo.metadata.userId),
//               status:
//                 paymentInfo.status == "approved"
//                   ? "paid"
//                   : paymentInfo.status == "pending"
//                   ? "payment_pending"
//                   : paymentInfo.status == "rejected"
//                   ? "rejected"
//                   : paymentInfo.status == "cancelled"
//                   ? "cancelled"
//                   : paymentInfo.status == "refunded"
//                   ? "refunded"
//                   : paymentInfo.status == "charged_back"
//                   ? "charged_back"
//                   : "charged_back",
//             });
//           }
//         }
//       }
//     } else if (topic === "merchant_order") {
//       const orderId = data?.id || req.query.id;

//       const merchantOrder = new MerchantOrder({
//         accessToken: process.env.MERCADOPAGO_ACCESS_TOKEN || "",
//       });

//       const orderInfo = await merchantOrder.get({ merchantOrderId: orderId });
//       const order = orderInfo;
//       const externalRef = orderInfo.external_reference;

//       if (order.status === "closed") {
//         // ✅ Buscar pagos aprobados dentro de la orden
//         const approvedPayments = order.payments!.filter(
//           (p: any) => p.status === "approved"
//         );

//         if (approvedPayments.length > 0) {
//           /// console.log("✅ La orden se cerró con pago aprobado");
//           // -> Éxito: marcar tu pedido como pagado
//           const slcOrder = await prisma.order.findFirst({
//             where: {
//               idOrder: Number(externalRef),
//             },
//           });

//           if (slcOrder) {
//             await prisma.order.update({
//               where: {
//                 idOrder: Number(externalRef),
//               },
//               data: {
//                 status: "paid",
//                 updatedAt: new Date(),
//               },
//             });

//             const slcSales = await prisma.sales.findMany({
//               where: {
//                 orderId: Number(externalRef),
//                 userId: Number(slcOrder.userId),
//               },
//             });

//             if (slcSales) {
//               await prisma.sales.updateMany({
//                 data: {
//                   status: "paid",
//                 },
//                 where: {
//                   userId: Number(slcOrder.userId),
//                   orderId: Number(externalRef),
//                   idSale: { in: slcSales.map((s) => Number(s.idSale)) },
//                 },
//               });
//             }

//             emitEvent("paidMP", {
//               idOrder: Number(externalRef),
//               idUser: Number(slcOrder.userId),
//               status: "paid",
//             });
//           }
//         } else {
//           // console.log("❌ La orden se cerró sin pagos aprobados");
//           const slcOrder = await prisma.order.findFirst({
//             where: {
//               idOrder: Number(externalRef),
//             },
//           });

//           if (slcOrder) {
//             await prisma.order.update({
//               where: {
//                 idOrder: Number(externalRef),
//               },
//               data: {
//                 status: "rejected",
//                 updatedAt: new Date(),
//               },
//             });

//             const slcSales = await prisma.sales.findMany({
//               where: {
//                 orderId: Number(externalRef),
//                 userId: Number(slcOrder.userId),
//               },
//             });

//             if (slcSales) {
//               await prisma.sales.updateMany({
//                 data: {
//                   status: "failed",
//                 },
//                 where: {
//                   userId: Number(slcOrder.userId),
//                   orderId: Number(externalRef),
//                   idSale: { in: slcSales.map((s) => Number(s.idSale)) },
//                 },
//               });

//               const slcShipment = await prisma.shipments.findMany({
//                 where: {
//                   orderId: Number(externalRef),
//                 },
//               });

//               await prisma.shipments.updateMany({
//                 data: {
//                   status: "cancelado",
//                   createdAt: new Date(),
//                 },
//                 where: {
//                   idShipment: {
//                     in: slcShipment.map((s) => Number(s.idShipment)),
//                   },
//                   orderId: Number(externalRef),
//                 },
//               });
//             }

//             emitEvent("paidMP", {
//               idOrder: Number(externalRef),
//               idUser: Number(slcOrder.userId),
//               status: "rejected",
//             });
//           }
//         }
//       } else if (order.status === "opened") {
//         // console.log("⏳ La orden sigue abierta, esperando pago"); //Esperando el pago
//       }
//     }

//     // res.sendStatus(200);
//   } catch (error: any) {
//     console.log("❌ Error en webhook:", error);
//     // res.sendStatus(500);
//   }
// };
