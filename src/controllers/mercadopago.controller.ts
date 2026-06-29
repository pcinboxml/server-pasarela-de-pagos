import { Request, Response } from "express";
import { Preference, Payment, MerchantOrder } from "mercadopago";
import { prisma } from "../db/prismaClient";
import dotenv from "dotenv";
import { DateTime } from "luxon";
import { emitEvent, emitToEvent } from "./../socket/socket.handler";
import { sdkMp } from "../config/mercadopago";
import crypto from "crypto";
import { PreferenceI } from "../interface/mp.interface";
import { generateNumberFromUUID, normalizeStoreId } from "../services/utils";
import { validatePaymentAmount } from "../services/shippingCalculation.service";
import CustomRequestI from "../interface/customrequest.interface";

dotenv.config({ path: ".env.prod" });

function resolveAuthenticatedUserId(req: CustomRequestI, bodyUserId: unknown): number | null {
  const authUserId = Number(req.idUser);
  if (!authUserId || Number.isNaN(authUserId)) return null;
  const requested = Number(bodyUserId);
  if (requested && !Number.isNaN(requested) && requested !== authUserId) {
    return null;
  }
  return authUserId;
}

export const preferencePago = async (req: CustomRequestI, res: Response) => {
  const { dataPurchase, amount, dataProduct, requiredFactura } = req.body;
  const userId = resolveAuthenticatedUserId(req, req.body?.userId);

  if (!userId || !dataPurchase || !dataProduct) {
    return res.status(userId ? 400 : 403).json({
      ok: false,
      message: userId ? "Faltan campos por enviar" : "Usuario no autorizado",
    });
  }

  const numericAmount = Number(amount);
  if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
    return res.status(400).json({ ok: false, message: "Monto inválido" });
  }

  const roundedAmount = Math.round(numericAmount * 100) / 100;

  const amountValidation = await validatePaymentAmount(
    roundedAmount,
    dataProduct,
    dataPurchase,
  );

  if (!amountValidation.ok) {
    return res.status(400).json({
      ok: false,
      message: amountValidation.message,
    });
  }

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
    const shippingExtras = Math.round((amountValidation.shippingExtras ?? 0) * 100) / 100;

    const mpItems = dataProduct.map((product: any) => ({
      id: String(product?.idProduct),
      title: product?.name,
      quantity: Number(product?.quantity),
      unit_price: Number(product?.price),
    }));

    const roundedExtras = shippingExtras;
    if (roundedExtras > 0) {
      mpItems.push({
        id: "envio-seguro",
        title: "Envío y seguro",
        quantity: 1,
        unit_price: roundedExtras,
      });
    }

    const response = await new Preference(sdkMp).create({
      body: {
        items: mpItems,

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

        notification_url:
          "https://server-pasarela-de-pagos-2e4098db43ab.herokuapp.com/api/v1/mercadopago/webHookMP",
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
            createdAt: new Date(),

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

    const payment = new Payment(sdkMp);

    const respPayment = await payment.get({
      id: event.data.id,
    });

    const paymentId = event.data.id.toString();
    const status = respPayment.status;
    const metadata = respPayment.metadata;
    const orderIdMeta = Number(metadata?.id_order ?? metadata?.idOrder);
    const userIdMeta = Number(metadata?.id_user ?? metadata?.idUser);

    // 🔕 Ignorar todo lo que no sea pago final
    if (!["approved", "paid"].includes(status!)) {
      return res.sendStatus(200);
    }

    if (!orderIdMeta || !userIdMeta) {
      console.error("Metadata incompleta", metadata);
      return res.sendStatus(200);
    }

    const paidAmount = Number(respPayment.transaction_amount ?? 0);
    const slcOrderPreview = await prisma.order.findFirst({
      where: { idOrder: orderIdMeta },
      select: { totalAmount: true },
    });

    if (slcOrderPreview?.totalAmount != null) {
      const expected = Math.round(Number(slcOrderPreview.totalAmount) * 100) / 100;
      if (Math.abs(paidAmount - expected) > 0.05) {
        console.error("Monto MP no coincide con orden", {
          paidAmount,
          expected,
          orderId: orderIdMeta,
        });
        return res.sendStatus(200);
      }
    }

    let dataNewStock: any[] = [];

    const resolveStatusPay = () =>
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
                  : "rejected";

    const postTxNotify = await prisma.$transaction(async (tx) => {
      const updatedOrder = await tx.order.updateMany({
        where: {
          idOrder: orderIdMeta,
          OR: [{ status: { not: "paid" } }, { idPayMP: null }],
        },
        data: {
          pay_method: "mercadopago",
          idPayMP: event?.data?.id.toString(),
          status: resolveStatusPay(),
          payment_plan: respPayment?.installments || null,
          updatedAt: respPayment?.date_approved?.toString() || "",
        },
      });

      if (updatedOrder.count === 0) {
        return null;
      }

      const slcOrder = await tx.order.findFirst({
        where: { idOrder: orderIdMeta },
      });

      const slcSales = await tx.sales.findMany({
        where: { orderId: orderIdMeta },
        include: { products: true },
      });

      await tx.sales.updateMany({
        where: { userId: userIdMeta, orderId: orderIdMeta },
        data: {
          status:
            respPayment.status == "paid" || respPayment.status == "approved"
              ? "paid"
              : "failed",
        },
      });

      if (respPayment.status == "paid" || respPayment.status == "approved") {
        for (const sale of slcSales) {
          const stockUpdate = await tx.products.updateMany({
            where: {
              idProduct: Number(sale.productId),
              stock: { gte: Number(sale.quantity) },
            },
            data: { stock: { decrement: Number(sale.quantity) } },
          });

          if (stockUpdate.count === 0) {
            throw new Error(`Stock insuficiente para producto ${sale.productId}`);
          }

          dataNewStock.push({
            idProduct: Number(sale.productId),
            stock: Number(sale.quantity),
          });
        }

        const slcCart = await tx.carts.findFirst({
          where: { userId: Number(slcOrder?.userId) },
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

        const dicotechLines = slcSales.filter(
          (s) => Number(s.products?.providerId) === 3,
        ).length;
        if (dicotechLines > 0) {
          console.warn(
            `[dicotech] MercadoPago orden ${slcOrder?.idOrder}: ${dicotechLines} línea(s) Dicotech sin enviar a API.`,
          );
        }
      }

      if (!slcOrder) {
        return null;
      }

      return {
        userId: Number(slcOrder.userId),
        idOrder: Number(slcOrder.idOrder),
        totalAmount: slcOrder.totalAmount,
        statusPay: resolveStatusPay(),
      };
    });

    if (postTxNotify) {
      emitEvent("updateOrder", {
        idUser: postTxNotify.userId,
        idOrder: postTxNotify.idOrder,
        method_pay: "mercadopago",
        totalAmount: postTxNotify.totalAmount,
        statusPay: postTxNotify.statusPay,
        statusShip: "procesando",
      });
      if (dataNewStock.length > 0) {
        emitEvent("updatedStock", dataNewStock);
      }
      emitToEvent(
        `user-${postTxNotify.userId}`,
        "removeStorageProgressPay2",
        true,
      );
    }

    return res.status(200).send("OK");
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
