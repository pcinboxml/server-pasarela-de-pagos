import { Request, Response } from "express";
import { Preference, Payment, MerchantOrder } from "mercadopago";
import { prisma } from "../db/prismaClient";
import dotenv from "dotenv";
import { DateTime } from "luxon";
import { emitEvent, emitToEvent } from "./../socket/socket.handler";
import { sdkMp } from "../config/mercadopago";
import crypto from "crypto";
import { PreferenceI } from "../interface/mp.interface";
import { clientDico, BRANCHES_DICO } from "./../config/dicotech";
import { generateNumberFromUUID, normalizeStoreId } from "../services/utils";

dotenv.config({ path: ".env.prod" });

export const preferencePago = async (req: Request, res: Response) => {
  const { userId, dataPurchase, amount, dataProduct, requiredFactura } =
    req.body;

  if (!userId || !dataPurchase || !dataProduct) {
    return res.status(400).json({
      ok: false,
      message: "Faltan campos por enviar",
    });
  }

  const roundedAmount = Math.round(Number(amount) * 100) / 100;

  let newDataPurchase = Object.entries(dataPurchase).map((d: any) => {
    let key = d[0].toString().split("-");
    let objData = d[1];

    return {
      storeId: key[0],
      provider: key[1],
      data: objData,
    };
  });

  const order = await prisma.order.create({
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

        metadata: {
          idOrder: Number(order.idOrder),
          idUser: Number(userId),
        },

        // notification_url:
        //   "https://server-pasarela-de-pagos-2e4098db43ab.herokuapp.com/api/v1/mercadopago/webHookMP",
        notification_url:
          "https://1371-177-245-254-110.ngrok-free.app/api/v1/mercadopago/webHookMP",

        back_urls: {
          success: "https://colt-fierce-eugena.ngrok-free.dev/estatusMP",
          //  success: `${process.env.BASE_URL_APP_CLIENT || ""}/estatusMP`,
        },
        auto_return: "approved",
      },
    });

    if (response) {
      await prisma.order.updateMany({
        where: {
          idOrder: order.idOrder,
        },
        data: {
          idPreferenceMP: response.id!.toString(),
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

      await prisma?.shipments?.createMany({
        //Esta si
        data: dataProduct?.map((item: any) => {
          const findStoreId = newDataPurchase?.find(
            (ndp) =>
              normalizeStoreId(ndp?.storeId) ===
              normalizeStoreId(item?.storeId),
          );

          return {
            orderId: Number(order?.idOrder),

            addressId: findStoreId?.data?.idAddress ?? null,

            status: "procesando",

            storeId: normalizeStoreId(findStoreId?.storeId),

            shipping_method: findStoreId?.data?.shipping_method ?? null,

            requireInsurance:
              findStoreId?.data?.costoSeguroEnvio &&
              Number(findStoreId.data.costoSeguroEnvio) > 0
                ? 1
                : 0,
          };
        }),
      });

      const slcUser = await prisma.users.findFirst({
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

      const slcAddress = await prisma.shipments.findFirst({
        where: {
          orderId: Number(order.idOrder),
        },
        include: {
          addresses: true,
        },
      });
      // emitEvent("newOrder", {
      //   idUser: Number(userId),
      //   idShipment: Number(createShipment?.idShipment),
      //   idOrder: Number(order.idOrder),
      //   name: `${slcUser?.name} ${
      //     slcUser?.lastname == null ? "" : slcUser.lastname
      //   }`,
      //   dataUser: [
      //     {
      //       name: slcUser?.name,
      //       lastName: slcUser?.lastname,
      //       email: slcUser?.email,
      //       phone1: slcAddress?.phone1 || 0,
      //       phone2: slcAddress?.phone2 || 0,
      //     },
      //   ],
      //   method_pay: "esperando",
      //   products: dataProduct?.map((item: any) => ({
      //     quantity: Number(item.quantity ?? 1),
      //     description: item.description,
      //     productName: item.name,
      //   })),
      //   totalAmount: totalAmount,
      //   address:
      //     idAddress == 0
      //       ? ""
      //       : [
      //           {
      //             city: slcAddress?.city,
      //             noExt: slcAddress?.noExt,
      //             noInt: slcAddress?.noInt,
      //             state: slcAddress?.state,
      //             street: slcAddress?.street,
      //             cologne: slcAddress?.cologne,
      //             country: "México",
      //           },
      //         ],
      //   statusPay: "pending",
      //   statusShip: "procesando",
      //   requiredFactura:
      //     order.requiredFactura && order.requiredFactura == 1 ? 1 : 0,
      //   createdAt: new Date(),
      //   updatedAt: "",

      //   billing:
      //     slcUser?.billing && slcUser?.billing?.length > 0
      //       ? [
      //           {
      //             userId: Number(slcUser?.billing?.[0]?.userId),
      //             orden: Number(order.idOrder),
      //             email: slcUser.email || "",
      //             correo: slcUser.email || "",
      //             street: slcUser?.billing?.[0]?.street || "",
      //             noExt: slcUser?.billing?.[0]?.noExt || "",
      //             noInt: slcUser?.billing?.[0]?.noInt || "",
      //             cologne: slcUser?.billing?.[0]?.cologne || "",
      //             city: slcUser?.billing?.[0]?.city || "",
      //             state: slcUser?.billing?.[0]?.state || "",
      //             country: "México",
      //             createdAt:
      //               slcUser?.billing?.[0]?.createdAt?.toLocaleString() || "",
      //             idBilling: Number(slcUser?.billing?.[0]?.idBilling),
      //             companyName: slcUser?.billing?.[0]?.companyName || "",
      //             rfc: slcUser?.billing?.[0]?.rfc || "",
      //             cfdi: slcUser?.billing?.[0]?.cfdi || "",
      //             taxRegimen: slcUser?.billing?.[0]?.taxRegimen || "",
      //             methodPay: slcUser?.billing?.[0]?.methodPay,
      //             codePostal: slcUser?.billing?.[0]?.codePostal || "",
      //             observations: slcUser?.billing?.[0]?.observations || "",
      //           },
      //         ]
      //       : [],
      // });

      emitEvent("newOrder", {
        idUser: Number(userId),
        // idShipment: Number(createShipment?.idShipment),
        idOrder: Number(order.idOrder),
        name: `${slcUser?.name} ${
          slcUser?.lastname == null ? "" : slcUser.lastname
        }`,
        dataUser: {
          name: slcUser?.name,
          lastName: slcUser?.lastname,
          email: slcUser?.email,
          phone1: slcAddress?.addresses?.phone1 || 0,
          phone2: slcAddress?.addresses?.phone2 || 0,
        },

        method_pay: "mercadopago",
        products: dataProduct?.map((item: any) => ({
          quantity: Number(item.quantity ?? 1),
          description: item.description,
          productName: item.name,
        })),
        totalAmount: amount,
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
    const event = req.body;
    console.log(event);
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

    const payment = new Payment(sdkMp);

    try {
      if (event?.type !== "payment") {
        return res.sendStatus(200);
      }

      // 2️⃣ event.data.id ES el payment_id
      const respPayment = await payment.get({
        id: event.data.id,
      });

      const metadata = respPayment?.metadata;

      let dataNewStock: any[] = [];

      const slcOrder = await prisma.order.findFirst({
        where: {
          idOrder: Number(metadata?.id_order),
        },
      });

      if (slcOrder && slcOrder.status == "paid") {
        return res.status(200).send("OK");
      }

      await prisma.$transaction(async (tx) => {
        const slcBranches = await prisma?.branches?.findMany();

        const slcOrder = await prisma.order.findFirst({
          where: { idOrder: Number(metadata?.id_order) },
        });

        const slcSales = await prisma.sales.findMany({
          where: { orderId: Number(metadata?.id_order) },
          include: {
            products: true,
          },
        });

        if (slcSales.length === 0) {
          return res.sendStatus(200);
        }
        // 1️⃣ Orden
        await tx.order.update({
          where: { idOrder: Number(metadata?.id_order) },
          data: {
            pay_method: "mercadopago",
            idPayMP: event?.data?.id.toString(),
            status:
              respPayment.status == "rejected"
                ? "rejected"
                : respPayment.status == "paid" ||
                    respPayment.status == "approved"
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

        // 2️⃣ Ventas
        await tx.sales.updateMany({
          where: {
            userId: Number(metadata?.id_user),
            orderId: Number(metadata?.id_order),
          },
          data: {
            status:
              respPayment.status == "rejected"
                ? "failed"
                : respPayment.status == "paid" ||
                    respPayment.status == "approved"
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
          where: { orderId: Number(metadata?.id_order) },
        });

        // await tx.shipments.update({
        //   where: { idShipment: slcShipment?.idShipment! },
        //   data: { status: "procesando" },
        // });

        if (respPayment.status == "paid" || respPayment.status == "approved") {
          emitToEvent(
            `user-${slcOrder?.userId}`,
            "removeStorageProgressPay2",
            true,
          );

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

            // if (result.count === 0) {
            //   throw new Error(
            //     `Stock insuficiente para el producto ${sale.productId}`
            //   );
            // }
          }

          // 4️⃣ Carrito
          // -------- CARRITO --------
          const slcCart = await prisma.carts.findFirst({
            where: { userId: Number(slcOrder?.userId) },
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
          try {
            const itemsProviderDicotech = slcSales
              .filter((s) => Number(s.products?.providerId) === 3)
              .map((s) => {
                const getNameBranche = BRANCHES_DICO?.find((bd) =>
                  slcBranches
                    ?.filter((branchesF) => Number(branchesF?.providerId) === 3)
                    .some((sb) => sb?.name === bd?.name),
                );
                return {
                  code: "MTLEDLG19M38A-B",
                  // code: s.products?.idProductExt?.toString(),
                  quantity: Number(s.quantity),
                  price: Number(s.products?.price),
                  sucursal: getNameBranche?.name || null,
                  storeId: getNameBranche?.id,
                  idProduct: Number(s?.productId),
                };
              });

            if (itemsProviderDicotech.length > 0) {
              const requests = itemsProviderDicotech.map((item) =>
                clientDico.post("/services/create-purchase", {
                  order: {
                    id: String(slcOrder?.idOrder),
                    store: 4,
                    //   store: item?.storeId,
                    items: [item],
                  },
                }),
              );

              const responses = await Promise.all(requests);

              // 👉 aquí tienes la data de cada petición
              const dataResponses = responses.map((res) => res);

              dataResponses.forEach(async (dataRes, index) => {
                if (dataRes?.status === 200) {
                  await prisma.sales.updateMany({
                    where: {
                      orderId: Number(slcOrder?.idOrder),
                      productId: Number(
                        itemsProviderDicotech[index]?.idProduct,
                      ),
                    },
                    data: {
                      // shipmentId: slcShipment[index]?.idShipment
                      //   ? Number(slcShipment[index]?.idShipment)
                      //   : 0,
                      purchaseId:
                        dataRes.data?.response?.data?.purchase_id.toString(),
                      invoiceNumber:
                        dataRes.data?.response?.data?.invoice_number.toString(),
                    },
                  });

                  if (slcShipment) {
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
                          const setTracking = await clientDico?.post(
                            "/services/set-tracking",
                            {
                              orders: [
                                {
                                  purchase_id:
                                    dataRes.data.response.data.purchase_id,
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
                            },
                          );

                          if (setTracking?.status === 200) {
                            await prisma.shipments.update({
                              where: {
                                idShipment: Number(shipment?.idShipment),
                              },
                              data: { trackingNumber: uniqueGuia },
                            });

                            console.log(`Tracking actualizado: ${uniqueGuia}`);
                          } else {
                            console.warn(
                              `No se pudo actualizar tracking: ${uniqueGuia}`,
                            );
                          }
                        } catch (error) {
                          console.error(
                            "Error al enviar tracking a cliente externo:",
                            error,
                          );
                          // Aquí podrías usar una cola de retrabajo (queue) para reintentar más tarde.
                        }
                      }
                    }
                  }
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

        // emitEvent("updateOrder", {
        //   idUser: Number(metadata?.id_user),
        //   idShipment: Number(slcShipment?.idShipment),
        //   idOrder: Number(metadata?.id_order),

        //   method_pay: "mercadopago",

        //   totalAmount: slcOrder?.totalAmount,
        //   updatedAt: slcOrder?.updatedAt || "",

        //   statusPay:
        //     respPayment.status == "rejected"
        //       ? "rejected"
        //       : respPayment.status == "paid" || respPayment.status == "approved"
        //       ? "paid"
        //       : respPayment.status == "cancelled"
        //       ? "cancelled"
        //       : respPayment.status == "charged_back"
        //       ? "charged_back"
        //       : respPayment.status == "pending" ||
        //         respPayment.status == "payment_status" ||
        //         respPayment.status == "in_process"
        //       ? "payment_pending"
        //       : respPayment.status == "refunded"
        //       ? "refunded"
        //       : "rejected",
        //   statusShip: "procesando",
        // });

        emitEvent("updateOrder", {
          idUser: Number(slcOrder?.userId),
          idOrder: Number(slcOrder?.idOrder),
          method_pay: "mercadopago",
          totalAmount: slcOrder?.totalAmount,
          statusPay:
            respPayment.status == "rejected"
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
        emitEvent("updatedStock", dataNewStock);
        // emitEvent("removeProgressPay", {
        //   idUser: Number(slcOrder?.userId),
        // });
        dataNewStock = [];
      });

      return res.status(200).send("OK");
    } catch (error) {
      console.error(error);
      return res.status(500).send("Error en el proceso de pago");
    }

    // console.log("Evento recibido de Mercado Pago:", req.body);
  } catch (error: any) {
    console.error(error);
    res.status(500).send("Error interno");
  }
};

export const getPaymentById = async (req: Request, res: Response) => {
  try {
    const { idUser, paymentId, preferenceId } = req.body;

    if (!idUser || !paymentId || !preferenceId) {
      return res
        .status(400)
        .json({ ok: false, message: "Faltan campos por enviar" });
    }

    //Buscar si la preferenceId corresponde al usuario

    const slcPreference = await prisma.order.findFirst({
      where: {
        userId: Number(idUser),
        idPreferenceMP: preferenceId.toString()!,
      },
    });

    if (!slcPreference) {
      return res
        .status(400)
        .json({ ok: false, message: "Preferencia no encontrada" });
    }

    const payment = new Payment(sdkMp);

    const respPayment = await payment.get({ id: paymentId.toString()! });

    if (!respPayment) {
      return res.status(400).json({ ok: false, message: "Pago no encontrado" });
    }

    return res.status(200).json({
      ok: true,
      data: {
        data: respPayment,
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
