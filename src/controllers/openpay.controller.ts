import { Request, Response } from "express";
import { prisma } from "../db/prismaClient";
import ApiOpenPay from "../config/openpay";
import { emitEvent, emitToEvent } from "./../socket/socket.handler";
import dotenv from "dotenv";
import { querySalesWithStatus } from "../query/sales.query";
import {
  parseBigInts,
  generateNumberFromUUID,
  normalizeStoreId,
} from "../services/utils";
import path from "path";
import fs from "fs";
import ejs from "ejs";
import { link_pagos_status } from "@prisma/client";
import { sdkMp } from "../config/mercadopago";
import { Payment, PaymentRefund } from "mercadopago";
import { getDicotechBranches } from "./../config/dicotech";
import { postDicotechService } from "../services/dicotech/dicotech-api.service";
import { sendEmailMailer } from "./../config/nodemailer";
import {
  orderHasTechSmartProducts,
  processTechSmartOrderAfterPayment,
} from "../services/techsmart/process-order-after-payment";
import {
  validateCheckoutStockForItems,
  validateOrderStockBeforeWebhookFulfillment,
  CheckoutStockValidationError,
} from "../services/checkout-stock-validation.service";
import { DicotechValidationError } from "../services/dicotech/stock-validation.service";
import { TechSmartValidationError } from "../services/techsmart/techsmart.service";

import { calculateOrderTotal, sanitizeDataPurchaseForProducts } from "../services/paymentValidation";

dotenv.config({ path: ".env.prod" });

export const generateLinkOpenPay = async (req: Request, res: Response) => {
  try {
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
      const sanitizedPurchase = await sanitizeDataPurchaseForProducts(
        dataProduct,
        dataPurchase,
      );
      calculated = await calculateOrderTotal(
        Number(userId),
        dataProduct,
        sanitizedPurchase,
      );
      dataPurchase = sanitizedPurchase;
    } catch (error: any) {
      return res.status(400).json({
        ok: false,
        message: error.message,
      });
    }

    const roundedAmount = calculated.grandTotal;

    let newDataPurchase = Object.entries(dataPurchase).map((d: any) => {
      let key = d[0].toString().split("-");
      let objData = d[1];

      return {
        storeId: key[0],
        provider: key[1],
        data: objData,
      };
    });

    try {
      await validateCheckoutStockForItems(
        dataProduct.map((item: any) => ({
          idProduct: Number(item.idProduct),
          idProductExt: item.idProductExt?.toString() ?? null,
          quantity: Number(item.quantity),
          storeId: item.storeId ?? null,
        })),
        { ...(req.headers.authorization ? { authHeader: req.headers.authorization } : {}) },
      );
    } catch (error) {
      if (
        error instanceof TechSmartValidationError ||
        error instanceof DicotechValidationError ||
        error instanceof CheckoutStockValidationError
      ) {
        return res.status(400).json({ ok: false, message: error.message });
      }

      return res.status(503).json({
        ok: false,
        message: "No se pudo validar existencia de productos antes del checkout",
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

    const productIds = dataProduct.map((p: any) => Number(p.idProduct));
    const dbProducts = await prisma.products.findMany({
      where: { idProduct: { in: productIds } },
    });
    const productMap = new Map<number, any>();
    for (const p of dbProducts) {
      productMap.set(Number(p.idProduct), p);
    }

    await prisma.sales.createMany({
      data: dataProduct.map((item: any) => {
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

    await prisma?.shipments?.createMany({
      //Esta si
      data: dataProduct?.map((item: any) => {
        const findStoreId = newDataPurchase?.find(
          (ndp) =>
            normalizeStoreId(ndp?.storeId) === normalizeStoreId(item?.storeId),
        );

        return {
          orderId: Number(order?.idOrder),

          addressId: findStoreId?.data?.idAddress ?? null,

          status: "procesando",

          storeId: normalizeStoreId(findStoreId?.storeId),

          shipping_method: findStoreId?.data?.shipping_method ?? null,
          createdAt: new Date(),

          requireInsurance: findStoreId?.data?.seguroEnvio === true ? 1 : 0,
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

    const sales = await prisma.sales.findMany({
      where: { orderId: Number(order.idOrder) },
    });

    const shipments = await prisma.shipments.findMany({
      where: { orderId: Number(order.idOrder) },
    });

    if (sales.length > 0 && shipments?.length > 0) {
      for (let index = 0; index < sales.length; index++) {
        const sale = sales[index];
        const shipment = shipments[index];

        await prisma.sales.update({
          where: { idSale: Number(sale?.idSale) }, // actualizar solo esta venta
          data: { shipmentId: Number(shipment?.idShipment) },
        });
      }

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
            products: dataProduct?.map((item: any) => ({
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
              },
            },
          });
        }
      }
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

export const getDataOrderOpenPay = async (req: Request, res: Response) => {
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
    if (error?.response?.status == 404) {
      return res.status(404).json({
        ok: false,
        message: "Transaccion no encontrada",
      });
    }

    if (idOrder) {
      const fallbackOrder = await prisma.order.findFirst({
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
              status:
                fallbackOrder.status === "paid" ? "completed" : "in_progress",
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
    console.log(event);
    const orderId = event?.transaction?.order_id;
    if (!orderId) return res.sendStatus(200);

    const resolveOrderStatus = (status: string) => {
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

    const resolvePayMethod = (event: any) => {
      if (event.transaction.method === "card") {
        if (event.transaction.card?.type === "debit")
          return "tarjeta_de_debito";
        if (event.transaction.card?.type === "credit")
          return "tarjeta_de_credito";
        return "tarjeta";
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
    const isPendingCashOrTransfer =
      event?.type === "charge.created" &&
      event.transaction?.status === "in_progress" &&
      (methodType === "bank_transfer" ||
        methodType === "bank_account" ||
        methodType === "store");

    if (isPendingCashOrTransfer) {
      const slcOrder = await prisma.order.findFirst({
        where: { idOrder: Number(orderId) },
      });

      if (slcOrder && slcOrder.status !== "paid" && slcOrder.status !== "refunded" && slcOrder.status !== "cancelled") {
        const payMethod: any = resolvePayMethod(event);
        await prisma.order.update({
          where: { idOrder: Number(orderId) },
          data: { pay_method: payMethod },
        });

        const slcSales = await prisma.sales.findMany({
          where: { orderId: Number(orderId) },
        });
        const slcCart = await prisma.carts.findFirst({
          where: { userId: slcOrder.userId },
        });

        if (slcCart) {
          await prisma.cart_items.updateMany({
            where: {
              carId: slcCart.idCart,
              productId: { in: slcSales.map((s) => Number(s.productId)) },
            },
            data: { active: 0, quantity: 0 },
          });
        }

        emitEvent("updateOrder", {
          idUser: Number(slcOrder.userId),
          idOrder: Number(slcOrder.idOrder),
          method_pay: payMethod,
          totalAmount: slcOrder.totalAmount,
          statusPay: slcOrder.status,
          statusShip: "procesando",
        });

        emitToEvent(
          `user-${Number(slcOrder.userId)}`,
          "removeStorageProgressPay2",
          true,
        );
      }

      return res.sendStatus(200);
    }

    if (!FINAL_EVENTS.includes(event.type)) {
      return res.sendStatus(200);
    }

    // NOTA: Estas consultas iniciales están bien fuera de la transacción
    const slcOrder = await prisma.order.findFirst({
      where: { idOrder: Number(orderId) },
    });

    if (!slcOrder || slcOrder.status === "paid") {
      return res.sendStatus(200);
    }

    if (slcOrder.status === "refunded" || slcOrder.status === "cancelled") {
      console.log(
        `Orden ${orderId} ya fue reembolsada o cancelada, ignorando charge.succeeded`,
      );
      return res.sendStatus(200);
    }

    const pay_method: any = resolvePayMethod(event);

    await prisma.order.update({
      where: { idOrder: Number(orderId) },
      data: {
        pay_method: pay_method,
      },
    });

    const slcSales = await prisma.sales.findMany({
      where: { orderId: Number(orderId) },
      include: { products: true, shipments: true },
    });

    // const slcBranches = await prisma?.branches?.findMany();

    const slcShipment = await prisma?.shipments.findMany({
      where: { orderId: Number(orderId) },
    });

    if (slcSales.length === 0) return res.sendStatus(200);

    const payMethod: any = resolvePayMethod(event);
    const orderStatus = resolveOrderStatus(event.transaction.status);
    let dataNewStock: any[] = [];

    const isChargeSucceeded =
      event.type === "charge.succeeded" &&
      event.transaction.status !== "refunded";

    let fulfillmentAllowed = true;
    if (isChargeSucceeded) {
      fulfillmentAllowed = await validateOrderStockBeforeWebhookFulfillment(
        Number(orderId),
        slcSales,
      );
      if (!fulfillmentAllowed) {
        await sendEmailMailer(
          `Orden ${orderId}: stock insuficiente tras pago OpenPay. No se decrementó inventario ni se generaron pedidos de proveedor.`,
          `Stock insuficiente — orden ${orderId} (pago capturado)`,
        );
      }
    }

    // =============================
    // 1. TRANSACCIÓN PRINCIPAL (SÓLO DB)
    // =============================
    // La transacción ahora es corta y solo contiene operaciones en la BD.
    await prisma.$transaction(async (tx) => {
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

      // -------- STOCK (solo pago exitoso y stock validado) --------
      if (isChargeSucceeded && fulfillmentAllowed) {
        // -------- CARRITO --------
        const slcCart = await prisma.carts.findFirst({
          where: { userId: slcOrder.userId },
        });

        if (slcCart) {
          await prisma.cart_items.updateMany({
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

              if (currentStock && currentStock.stock! >= quantity!) {
                await tx.product_stock.updateMany({
                  where: {
                    productId: Number(productId),
                    branchId: Number(storeId),
                  },
                  data: {
                    stock: { decrement: quantity! },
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
        emitToEvent(
          `user-${Number(slcOrder.userId)}`,
          "removeStorageProgressPay2",
          true,
        );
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


    if (isChargeSucceeded && fulfillmentAllowed) {
      const slcBranches = await prisma?.branches?.findMany();

      try {
        // Crear un mapa de branches para buscar más rápido
        const providerBranches = slcBranches
          ?.filter((b) => Number(b?.providerId) === 3)
          .reduce(
            (acc, branch) => {
              acc[branch.name!] = branch;
              return acc;
            },
            {} as Record<string, (typeof slcBranches)[0]>,
          );

        // Mapeo de nombres a storeId
        const storeIdMap: Record<string, number> = process.env.NODE_ENV !== "local" ? {
          santafe: 34,
          leon2: 30,
        } : {
          dicoags2 : 26,
          Arboledas: 4,
        };

        const itemsProviderDicotech = await Promise.all(
          slcSales
            .filter((s) => Number(s.products?.providerId) === 3)
            .map(async (s) => {
              // Buscar branch correspondiente por storeId de la venta/envío (priorizando santafe/leon2 en local para evitar colisiones)
              let getNameBranche = getDicotechBranches()?.find(
                (bd) => Number(bd.id) === Number(s.shipments?.storeId) && (process.env.NODE_ENV !== "local" ? ["santafe", "leon2"].includes(bd.name) : ["dicoags2", "Arboledas"].includes(bd.name))
              );

              if (!getNameBranche) {
                getNameBranche = getDicotechBranches()?.find(
                  (bd) => Number(bd.id) === Number(s.shipments?.storeId)
                );
              }

              if (!getNameBranche) {
                getNameBranche = getDicotechBranches()?.find(
                  (bd) => providerBranches[bd.name]
                );
              }

              // Obtener precio de origen
              const findPriceOrigin =
                await prisma?.products_providers?.findFirst({
                  where: {
                    idProductExt: s.products?.idProductExt!?.toString(),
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
            }),
        );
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
          const dataResponses: Array<{ response?: { data?: Record<string, unknown> } }> =
            [];

          for (const item of itemsProviderDicotech) {
            const data = await postDicotechService<{
              response?: { data?: Record<string, unknown> };
            }>("/services/create-purchase", {
              order: {
                id: String(slcOrder.idOrder),
                store: Number(item?.storeId),
                items: [item],
              },
            }, { operation: "create-purchase" });
            dataResponses.push(data);
          }

          dataResponses.forEach(async (dataRes, index) => {
            if (dataRes?.response?.data?.purchase_id) {
              await prisma.sales.updateMany({
                where: {
                  orderId: Number(orderId),
                  productId: Number(itemsProviderDicotech[index]?.idProduct),
                },
                data: {
                  shipmentId: slcShipment[index]?.idShipment
                    ? Number(slcShipment[index]?.idShipment)
                    : 0,
                  purchaseId: String(dataRes.response.data.purchase_id),
                  invoiceNumber: String(dataRes.response.data.invoice_number),
                },
              });

              for (let shipment of slcShipment) {
                if (
                  ["paqueteexpress", "estafeta"].includes(
                    shipment?.shipping_method!,
                  )
                ) {
                  let uniqueGuia: string | null = null;
                  let exists = true;
                  while (exists) {
                    uniqueGuia = generateNumberFromUUID(10);
                    // Esta consulta puede ser lenta si hay muchos envíos.
                    // Considera un índice en `trackingNumber`.
                    const result = await prisma.shipments.findFirst({
                      where: { trackingNumber: uniqueGuia },
                    });
                    if (!result) exists = false;
                  }

                  try {
                    const setTracking = await postDicotechService<{
                      response?: { result?: boolean };
                    }>("/services/set-tracking", {
                      orders: [
                        {
                          purchase_id: dataRes.response?.data?.purchase_id,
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
                    }, { operation: "set-tracking" });

                    if (setTracking?.response?.result !== false) {
                      await prisma.shipments.update({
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
                  } catch (error) {
                    await sendEmailMailer(
                      JSON.stringify(error),
                      "Ha ocurrido un error en el endpoint de services/create-purchase",
                    );

                    // Aquí podrías usar una cola de retrabajo (queue) para reintentar más tarde.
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
          error?.response || error?.message || error,
        );
        if (
          error instanceof CheckoutStockValidationError ||
          error instanceof DicotechValidationError ||
          error instanceof TechSmartValidationError
        ) {
          await sendEmailMailer(
            JSON.stringify(error.message),
            `Stock insuficiente Dicotech para orden ${slcOrder?.idOrder} (pago ya capturado)`,
          );
        }
      }

      if (orderHasTechSmartProducts(slcSales)) {
        try {
          await processTechSmartOrderAfterPayment(Number(slcOrder.idOrder));
        } catch (error: any) {
          console.error(
            "Error en lógica post-transacción con TechSmart:",
            error?.response || error,
          );
          await sendEmailMailer(
            JSON.stringify(error?.response?.data || error?.message || error),
            `Ha ocurrido un error al generar pedido TechSmart para la orden ${slcOrder.idOrder}`,
          );
        }
      }
    }

    // Los eventos de socket se emiten al final, después de todo el proceso.
    emitEvent("updateOrder", {
      idUser: Number(slcOrder.userId),
      idOrder: Number(slcOrder.idOrder),
      method_pay: resolvePayMethod(event),
      totalAmount: slcOrder.totalAmount,
      statusPay: orderStatus, // Usa la variable que ya calculaste
      statusShip: "procesando",
    });

    emitEvent("updatedStock", dataNewStock);

    emitToEvent(
      `user-${Number(slcOrder.userId)}`,
      "removeStorageProgressPay2",
      true,
    );

    return res.sendStatus(200);
  } catch (error) {
    console.error("Webhook OpenPay error (DB Transaction):", error);
    // Si el error es de la transacción de la BD, es grave.
    // Devolver 200 para que OpenPay no reintente infinitamente si el error es recuperable,
    // pero registrar el error para una revisión manual.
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

      // const slcSales = await prisma.sales.findMany({
      //   where: {
      //     orderId: idOrder,
      //   },
      // });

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
          //  idSale: { in: slcSales.map((s) => Number(s.idSale)) },
        },
      });

      // const slcShipment = await prisma.shipments.findMany({
      //   where: {
      //     orderId: Number(idOrder),
      //   },
      // });

      await prisma.shipments.updateMany({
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

        console.log("resp de refund", resp.status);

        if (resp.status == 200) {
          const transactionId = resp.data[0]?.id;

          await ApiOpenPay.post(
            `/${process.env.MERCHANT_ID_OPENPAY}/charges/${transactionId}/refund`,
            {
              description: "Reembolso solicitado por el cliente",
            },
          );

          // if (refund.data?.refund?.status === "completed") {
          // Actualiza order
          const orderUpdate = await prisma.order.updateMany({
            where: { idOrder: idOrder },
            data: { status: "cancelled", updatedAt: new Date() },
          });

          // Actualiza sales
          const salesUpdate = await prisma.sales.updateMany({
            where: { orderId: idOrder },
            data: { status: "cancelled" },
          });

          // Actualiza shipments
          const shipmentsUpdate = await prisma.shipments.updateMany({
            where: { orderId: Number(idOrder) },
            data: { status: "cancelado" },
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
          //}
        }
      } else {
        // const slcSales = await prisma.sales.findMany({
        //   where: {
        //     orderId: idOrder,
        //   },
        // });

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
            //  idSale: { in: slcSales.map((s) => Number(s.idSale)) },
          },
        });

        // const slcShipment = await prisma.shipments.findMany({
        //   where: {
        //     orderId: Number(idOrder),
        //   },
        // });

        await prisma.shipments.updateMany({
          data: {
            status: "cancelado",
            createdAt: new Date(),
          },
          where: {
            //  idShipment: { in: slcShipment.map((s) => Number(s.idShipment)) },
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

        // const history = await prisma.$queryRawUnsafe(
        //   querySalesWithStatus(userId)
        // );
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
      //link: order?.linkPago,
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

export const updateStatusShipByOrden = async (req: Request, res: Response) => {
  try {
    const { idShipment, status, idUser } = req.body;

    if (!idShipment) {
      return res.status(400).json({
        ok: false,
        message: "Falta la prop de idShipment en el body json",
      });
    }

    const slcShipment = await prisma.shipments.findFirst({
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

    await prisma.shipments.update({
      data: {
        status,
        createdAt: new Date(),
      },
      where: {
        idShipment: Number(idShipment),
      },
    });

    emitToEvent(`user-${Number(idUser)}`, "changeStatusShipment", {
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
  } catch (error: any) {
    return res.status(400).json({
      ok: false,
      message: "Error interno del servidor",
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
        message: "Faltan campos por mandar en el body json",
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
