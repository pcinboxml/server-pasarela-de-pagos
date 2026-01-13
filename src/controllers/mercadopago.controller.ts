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

        notification_url:
          "https://server-pasarela-de-pagos-2e4098db43ab.herokuapp.com/api/v1/mercadopago/webHookMP",

        back_urls: {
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
      if (!slcUser) {
        return res
          .status(400)
          .json({ ok: false, message: `Usuario ${userId} no encontrado` });
      }

      const slcAddress = await prisma.addresses.findFirst({
        where: {
          idAddress: Number(idAddress),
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
            phone1: slcAddress?.phone1 || 0,
            phone2: slcAddress?.phone2 || 0,
          },
        ],
        method_pay: "esperando",
        products: dataProduct?.map((item: any) => ({
          quantity: Number(item.quantity ?? 1),
          description: item.description,
          productName: item.name,
        })),
        totalAmount: totalAmount,
        address:
          idAddress == 0
            ? ""
            : [
                {
                  city: slcAddress?.city,
                  noExt: slcAddress?.noExt,
                  noInt: slcAddress?.noInt,
                  state: slcAddress?.state,
                  street: slcAddress?.street,
                  cologne: slcAddress?.cologne,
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
    const xSignature = req.headers["x-signature"];
    const xRequestId = req.headers["x-request-id"];
    const dataID = event?.id;

    if (!xSignature || !xRequestId || !dataID) {
      return res.status(400).send("Invalid request");
    }

    const parts = !Array.isArray(xSignature)
      ? xSignature.split(",").map((p: any) => p.trim())
      : xSignature.map((p: any) => p.trim());

    let ts = "";
    let hash = "";

    for (const part of parts) {
      const [key, value] = part.split("=");
      if (key === "ts") ts = value;
      if (key === "v1") hash = value;
    }

    const secret = process.env.MP_CLIENT_SECRET!;

    const manifest = `id:${dataID};request-id:${xRequestId};ts:${ts};`;

    const calculatedHash = crypto
      .createHmac("sha256", secret)
      .update(manifest)
      .digest("hex");

    if (calculatedHash !== hash) {
      console.error("HMAC verification failed", {
        calculatedHash,
        hash,
        manifest,
      });
      return res.status(400).send("Invalid signature");
    }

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

      await prisma.$transaction(async (tx) => {
        const slcOrder = await prisma.order.findFirst({
          where: { idOrder: Number(metadata?.id_order) },
        });

        const slcSales = await prisma.sales.findMany({
          where: { orderId: Number(metadata?.id_order) },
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
        const slcCart = await tx.carts.findFirst({
          where: { userId: Number(metadata?.id_user) },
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
          where: { orderId: Number(metadata?.id_order) },
        });

        await tx.shipments.update({
          where: { idShipment: slcShipment?.idShipment! },
          data: { status: "procesando" },
        });

        emitEvent("updateOrder", {
          idUser: Number(metadata?.id_user),
          idShipment: Number(slcShipment?.idShipment),
          idOrder: Number(metadata?.id_order),

          method_pay: "mercadopago",

          totalAmount: slcOrder?.totalAmount,
          updatedAt: slcOrder?.updatedAt || "",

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
              : "rejected",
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
