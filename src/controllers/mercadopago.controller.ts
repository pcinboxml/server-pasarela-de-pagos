import { Request, Response } from "express";
import { Preference, Payment } from "mercadopago";
import { prisma } from "../db/prismaClient";
import { DateTime } from "luxon";
import { emitEvent, emitToEvent } from "./../socket/socket.handler";
import { sdkMp } from "../config/mercadopago";
import crypto from "crypto";
import { rollbackCreatedOrder } from "../utils/order-rollback.util";
import { PreferenceI } from "../interface/mp.interface";
import { generateNumberFromUUID, normalizeStoreId, resolveShipmentStoreId } from "../services/utils";
import {
  isMercadoPagoWebhookActionable,
} from "../services/paymentWebhook.service";
import { validatePaymentAmount } from "../services/shippingCalculation.service";
import {
  buildShipmentCreateRowsForProductLines,
  buildCheckoutGroupKey,
  listCheckoutGroupKeysInOrder,
  parsePurchaseGroupEntries,
} from "../services/order-shipment.service";
import {
  handleMercadoPagoWebhookRequest,
  resolveMercadoPagoWebhookUrl,
  syncMercadoPagoPaymentById,
} from "../services/mercadopagoWebhook.service";
import { buildMercadoPagoClientReturnUrl } from "../utils/mercadopago.helpers";
import CustomRequestI from "../interface/customrequest.interface";
import axios from "axios";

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
  let createdOrderId: number | null = null;
  try {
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
    createdOrderId = Number(order.idOrder);

    const shippingExtras = Math.round((amountValidation.shippingExtras ?? 0) * 100) / 100;

    const mpItems = trustedProducts.map((product: any) => ({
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

        notification_url: resolveMercadoPagoWebhookUrl(),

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
        data: trustedProducts.map((item: any) => ({
          productId: Number(item.idProduct),
          orderId: Number(order.idOrder),
          userId: Number(order.userId),
          quantity: Number(item.quantity),
          total: Number(item.price) * Number(item.quantity),
          status: "pending",
        })),
      });

      await prisma?.shipments?.createMany({
        data: buildShipmentCreateRowsForProductLines({
          orderId: Number(order.idOrder),
          products: trustedProducts,
          purchaseGroups: newDataPurchase,
          resolveStoreId: (item) =>
            resolveShipmentStoreId(item, newDataPurchase),
        }),
      });

      const sales = await prisma.sales.findMany({
        where: { orderId: Number(order.idOrder) },
        orderBy: { idSale: "asc" },
      });

      const shipments = await prisma.shipments.findMany({
        where: { orderId: Number(order.idOrder) },
        orderBy: { idShipment: "asc" },
      });

      if (sales.length > 0 && shipments.length > 0) {
        const groupKeys = listCheckoutGroupKeysInOrder(trustedProducts);
        const shipmentIdByGroupKey = new Map<string, number>();
        groupKeys.forEach((key, idx) => {
          const shipment = shipments[idx];
          if (shipment) {
            shipmentIdByGroupKey.set(key, Number(shipment.idShipment));
          }
        });
        const fallbackShipmentId =
          shipments.length === 1 && shipments[0]
            ? Number(shipments[0].idShipment)
            : null;

        for (let index = 0; index < sales.length; index++) {
          const sale = sales[index];
          const product = trustedProducts[index];
          if (!sale) continue;

          const groupKey = product
            ? buildCheckoutGroupKey(product.storeId, product.providerId)
            : "";
          const shipmentId =
            (groupKey ? shipmentIdByGroupKey.get(groupKey) : undefined) ??
            fallbackShipmentId;
          if (shipmentId == null) continue;

          await prisma.sales.update({
            where: { idSale: Number(sale.idSale) },
            data: { shipmentId },
          });
        }
      }

      const slcUser = await prisma.users.findFirst({
        where: {
          idUser: Number(userId),
        },
        include: {
          billing: true,
        },
      });
      if (!slcUser) {
        if (createdOrderId) await rollbackCreatedOrder(createdOrderId);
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
        name: `${slcUser?.name} ${slcUser?.lastname == null ? "" : slcUser.lastname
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

    if (createdOrderId) await rollbackCreatedOrder(createdOrderId);
    return res.status(502).json({
      ok: false,
      message: "MercadoPago no devolvió una preferencia de pago válida",
    });
  } catch (error: any) {
    if (createdOrderId) await rollbackCreatedOrder(createdOrderId);
    return res.status(500).json({
      ok: false,
      message: "Error interno del servidor",
      error: error.message,
    });
  }
};

export const webHookMP = async (req: Request, res: Response) => {
  try {
    await handleMercadoPagoWebhookRequest(req);
    return res.sendStatus(200);
  } catch (error) {
    console.warn("[webhook] MercadoPago error no fatal", error);
    return res.sendStatus(200);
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

    let syncResult = null;
    if (isMercadoPagoWebhookActionable(respPayment.status)) {
      try {
        syncResult = await syncMercadoPagoPaymentById(paymentId.toString());
      } catch (error) {
        console.warn("[mercadopago] Error al sincronizar pago en retorno", {
          paymentId,
          error,
        });
      }
    }

    return res.status(200).json({
      ok: true,
      data: {
        data: respPayment,
        sync: syncResult,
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

/** Redirección inmediata a /estatusMP en el cliente (sin HTML intermedio). */
export const checkoutReturnRedirect = (req: Request, res: Response) => {
  const queryString = new URLSearchParams(
    req.query as Record<string, string>,
  ).toString();
  return res.redirect(302, buildMercadoPagoClientReturnUrl(queryString));
};


export const getPaymentInstallments = async (req: Request, res: Response) => {
  try {
    const { amount } = req.query;

    if (!amount) {
      return res.status(400).json({ ok: false, message: "Falta el monto" });
    }

    // Usaremos "visa" como estándar para consultar las cuotas generales
    // de la cuenta, ya que MP suele configurarlas globalmente para las tarjetas de crédito.
    const response = await axios.get(
      `https://api.mercadopago.com/v1/payment_methods/installments?public_key=${process.env.MP_PUBLIC_KEY}&amount=${amount}&payment_method_id=visa`,
      {
        headers: {
          "Content-Type": "application/json",
        },
      }
    );

    if (response.status === 200) {
      // Retornamos directamente el primer elemento, que contiene el array `payer_costs`
      const data = response.data && response.data.length > 0 ? response.data[0] : null;

      return res.status(200).json({ ok: true, data });
    } else {
      return res.status(500).json({
        ok: false,
        message: "Error al consultar meses sin intereses",
        error: response.data,
      });
    }


  } catch (error: any) {
    return res.status(500).json({
      ok: false,
      message: "Error al consultar meses sin intereses",
      error: error.message,
    });
  }
};
