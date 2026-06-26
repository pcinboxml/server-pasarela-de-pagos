import { Request, Response } from "express";
import { Preference, Payment, MerchantOrder } from "mercadopago";
import { prisma } from "../db/prismaClient";
import { DateTime } from "luxon";
import { emitEvent, emitToEvent } from "./../socket/socket.handler";
import { sdkMp } from "../config/mercadopago";
import crypto from "crypto";
import { PreferenceI } from "../interface/mp.interface";
import { dispatchPostPaymentOrder } from "../services/post-payment-dispatch.service";
import {
  buildMercadoPagoWebhookEventId,
  registerWebhookEvent,
} from "../services/webhook-dedup.service";
import { generateNumberFromUUID } from "../services/utils";
import { calculateOrderTotal, sanitizeDataPurchaseForProducts } from "../services/paymentValidation";
import {
  createOrderSalesAndShipments,
  parsePurchaseGroupEntries,
} from "../services/order-shipment.service";
import { sendEmailMailer } from "./../config/nodemailer";
import {
  validateCheckoutStockForItems,
  validateOrderStockBeforeWebhookFulfillment,
  CheckoutStockValidationError,
  shouldBlockCheckoutOnStockError,
} from "../services/checkout-stock-validation.service";
import {
  DicotechValidationError,
} from "../services/dicotech/stock-validation.service";
import { TechSmartValidationError } from "../services/techsmart/techsmart.service";
import {
  assertMercadoPagoProductionCredentials,
  buildMercadoPagoClientReturnUrl,
  buildMercadoPagoPreferencePaymentMethods,
  buildMercadoPagoPreferenceReturnConfig,
  getMercadoPagoWebhookUrl,
  getMercadoPagoPaymentPreferenceId,
  resolveMercadoPagoCheckoutUrl,
  shouldUseMercadoPagoSandboxCheckoutUrl,
} from "../utils/mercadopago.helpers";

export const preferencePago = async (req: Request, res: Response) => {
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

  const newDataPurchase = parsePurchaseGroupEntries(dataPurchase);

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
    if (shouldBlockCheckoutOnStockError(error)) {
      return res.status(400).json({
        ok: false,
        message: error instanceof Error ? error.message : "Stock insuficiente",
      });
    }

    if (
      error instanceof TechSmartValidationError ||
      error instanceof DicotechValidationError ||
      error instanceof CheckoutStockValidationError
    ) {
      console.warn(
        "[checkout] Proveedor externo no disponible; se permite continuar con el pago.",
        error instanceof Error ? error.message : error,
      );
    } else {
      return res.status(503).json({
        ok: false,
        message: "No se pudo validar existencia de productos antes del checkout",
      });
    }
  }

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
    const productIds = dataProduct.map((p: any) => Number(p.idProduct));
    const dbProducts = await prisma.products.findMany({
      where: { idProduct: { in: productIds } },
    });
    const productMap = new Map<number, any>();
    for (const p of dbProducts) {
      productMap.set(Number(p.idProduct), p);
    }

    const mpReturnConfig = buildMercadoPagoPreferenceReturnConfig();
    assertMercadoPagoProductionCredentials();

    const response = await new Preference(sdkMp).create({
      body: {
        items: [
          ...dataProduct.map((product: any) => {
            const dbProd = productMap.get(Number(product.idProduct));
            return {
              id: String(product?.idProduct),
              title: dbProd?.name || product?.name,
              quantity: Number(product?.quantity),
              unit_price: Number(dbProd?.price || product?.price),
            };
          }),
          ...(calculated.shippingTotal > 0
            ? [
              {
                id: "shipping_cost",
                title: "Costo de Envío",
                quantity: 1,
                unit_price: calculated.shippingTotal,
              },
            ]
            : []),
          ...(calculated.insuranceTotal > 0
            ? [
              {
                id: "insurance_cost",
                title: "Seguro de Envío",
                quantity: 1,
                unit_price: calculated.insuranceTotal,
              },
            ]
            : []),
        ],

        payment_methods: buildMercadoPagoPreferencePaymentMethods(),

        metadata: {
          id_order: Number(order.idOrder),
          id_user: Number(userId),
          idOrder: Number(order.idOrder),
          idUser: Number(userId),
        },

        external_reference: String(order.idOrder),

        notification_url: getMercadoPagoWebhookUrl(),

        ...mpReturnConfig,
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

      await createOrderSalesAndShipments({
        orderId: Number(order.idOrder),
        userId: Number(order.userId),
        dataProduct,
        productMap,
        purchaseGroups: newDataPurchase,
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
        data: {
          ...response,
          checkout_url: resolveMercadoPagoCheckoutUrl(response),
          is_sandbox: shouldUseMercadoPagoSandboxCheckoutUrl(),
          idOrder: Number(order.idOrder),
        },
      });
    }
  } catch (error: any) {
    await prisma.order.updateMany({
      where: { idOrder: order.idOrder },
      data: { status: "cancelled" },
    });

    const configError =
      typeof error?.message === "string" &&
      (error.message.includes("Mercado Pago") ||
        error.message.includes("back_url") ||
        error.message.includes("BASE_URL_APP_CLIENT") ||
        error.message.includes("MP_ACCESS_TOKEN"));

    const mpApiMessage =
      error?.cause?.[0]?.description ||
      error?.cause?.message ||
      error?.message;

    return res.status(configError ? 400 : 500).json({
      ok: false,
      message: configError
        ? error.message
        : "Error al crear preferencia de Mercado Pago",
      error: mpApiMessage,
    });
  }
};

export const webHookMP = async (req: Request, res: Response) => {
  try {
    const event = req.body;
    const xSignature = req.headers["x-signature"];
    const xRequestId = req.headers["x-request-id"];
    const dataID = event?.data?.id ?? event?.id;
    const webhookSecret =
      process.env.MP_CLIENT_SECRET || process.env.MP_WEBHOOK_SECRET;
    const verifyWebhook =
      process.env.MP_WEBHOOK_VERIFY !== "false" && Boolean(webhookSecret);

    if (verifyWebhook) {
      if (!xSignature || !xRequestId || !dataID) {
        return res.status(400).send("Invalid request");
      }

      const signatureHeader = Array.isArray(xSignature)
        ? xSignature[0] ?? ""
        : String(xSignature ?? "");
      const parts = signatureHeader.split(",").map((part) => part.trim());

      let ts = "";
      let hash = "";

      for (const part of parts) {
        const [key, value] = part.split("=");
        if (key === "ts") ts = value ?? "";
        if (key === "v1") hash = value ?? "";
      }

      const manifest = `id:${dataID};request-id:${xRequestId};ts:${ts};`;
      const calculatedHash = crypto
        .createHmac("sha256", webhookSecret!)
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
    }

    console.log("event: ", event);

    const isPaymentNotification =
      event?.type === "payment" ||
      (typeof event?.action === "string" &&
        event.action.startsWith("payment.")) ||
      (String(req.query?.topic || "") === "payment" && req.query?.id);

    if (!isPaymentNotification) {
      return res.sendStatus(200);
    }

    const payment = new Payment(sdkMp);

    const paymentIdRaw =
      event?.data?.id ??
      req.query?.id ??
      req.query?.["data.id"];
    const paymentId = String(paymentIdRaw);

    const respPayment = await payment.get({
      id: paymentId,
    });

    const webhookDedup = await registerWebhookEvent({
      gateway: "mercadopago",
      eventId: buildMercadoPagoWebhookEventId(paymentId, event),
      orderId: null,
    });

    if (webhookDedup === "duplicate") {
      console.log(
        `[webhook][mercadopago] Evento duplicado ignorado para pago ${paymentId}`,
      );
      return res.sendStatus(200);
    }

    const paymentRecord = respPayment as unknown as Record<string, unknown>;
    const preferenceIdFromPayment =
      getMercadoPagoPaymentPreferenceId(paymentRecord);
    const status = respPayment.status;
    const metadata = respPayment.metadata;
    let idOrderMeta = Number(
      metadata?.id_order ?? metadata?.idOrder ?? 0,
    );
    let idUserMeta = Number(metadata?.id_user ?? metadata?.idUser ?? 0);

    const externalRef = respPayment.external_reference;
    if (
      !idOrderMeta &&
      externalRef &&
      externalRef !== "null" &&
      Number.isFinite(Number(externalRef))
    ) {
      idOrderMeta = Number(externalRef);
    }

    if (!idOrderMeta && preferenceIdFromPayment) {
      const orderByPreference = await prisma.order.findFirst({
        where: { idPreferenceMP: preferenceIdFromPayment },
      });
      if (orderByPreference) {
        idOrderMeta = Number(orderByPreference.idOrder);
        idUserMeta = Number(orderByPreference.userId);
      }
    }

    if (!idOrderMeta) {
      const orderByPayment = await prisma.order.findFirst({
        where: { idPayMP: paymentId },
      });
      if (orderByPayment) {
        idOrderMeta = Number(orderByPayment.idOrder);
        idUserMeta = Number(orderByPayment.userId);
      }
    }

    // 🔕 Ignorar todo lo que no sea pago final
    if (!["approved", "paid"].includes(status!)) {
      return res.sendStatus(200);
    }

    if (!idOrderMeta || !idUserMeta) {
      console.error("Metadata incompleta", {
        metadata,
        external_reference: externalRef,
        preference_id: preferenceIdFromPayment,
        payment_id: paymentId,
      });
      return res.sendStatus(200);
    }

    let dataNewStock: any[] = [];
    let postPaymentContext: {
      idOrder: number;
      userId: number;
      totalAmount: number | null;
      slcSales: typeof preSales;
      slcShipment: Awaited<ReturnType<typeof prisma.shipments.findMany>>;
    } | null = null;

    const isPaid =
      respPayment.status === "paid" || respPayment.status === "approved";

    const preSales = isPaid
      ? await prisma.sales.findMany({
          where: { orderId: idOrderMeta },
          include: { products: true, shipments: true },
        })
      : [];

    let fulfillmentAllowed = true;
    if (isPaid && preSales.length > 0) {
      fulfillmentAllowed = await validateOrderStockBeforeWebhookFulfillment(
        idOrderMeta,
        preSales,
      );
      if (!fulfillmentAllowed) {
        await sendEmailMailer(
          `Orden ${idOrderMeta}: stock insuficiente tras pago MercadoPago. No se decrementó inventario ni se generaron pedidos de proveedor.`,
          `Stock insuficiente — orden ${idOrderMeta} (pago capturado)`,
        );
      }
    }

    await prisma.$transaction(async (tx) => {
      // 🔐 CANDADO REAL (ANTI DUPLICADOS)
      const updatedOrder = await tx.order.updateMany({
        where: {
          idOrder: idOrderMeta,
          OR: [{ status: { not: "paid" } }, { idPayMP: null }],
        },
        data: {
          pay_method: "mercadopago",
          idPayMP: paymentId,
          status:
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
          payment_plan: respPayment?.installments || null,
          updatedAt: respPayment?.date_approved?.toString() || "",
        },
      });

      // 👉 Si nadie fue actualizado, otro webhook ya ganó
      if (updatedOrder.count === 0) {
        // console.log("Webhook duplicado ignorado:", paymentId);
        return;
      }

      const slcOrder = await prisma.order.findFirst({
        where: {
          idOrder: idOrderMeta,
        },
      });

      const slcSales = await prisma.sales.findMany({
        where: { orderId: idOrderMeta },
        include: {
          products: true,
          shipments: true,
        },
      });

      // 2️⃣ Ventas
      await tx.sales.updateMany({
        where: {
          userId: idUserMeta,
          orderId: idOrderMeta,
        },
        data: {
          status:
            respPayment.status == "rejected"
              ? "failed"
              : respPayment.status == "paid" || respPayment.status == "approved"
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
        where: { orderId: idOrderMeta },
      });

      if (isPaid && fulfillmentAllowed) {
        // 3️⃣ Stock (CRÍTICO) — solo tras validación live previa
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

        postPaymentContext = {
          idOrder: idOrderMeta,
          userId: Number(slcOrder?.userId),
          totalAmount:
            slcOrder?.totalAmount != null
              ? Number(slcOrder.totalAmount)
              : null,
          slcSales,
          slcShipment,
        };
      }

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
      // console.log("enviando evento de removeStorageProgressPay2");
      // console.log("slcOrder", slcOrder);
      emitToEvent(
        `user-${Number(slcOrder?.userId)}`,
        "removeStorageProgressPay2",
        true,
      );
      // emitEvent("removeProgressPay", {
      //   idUser: Number(slcOrder?.userId),
      // });
      dataNewStock = [];
    });

    if (postPaymentContext) {
      const { idOrder, slcSales, slcShipment } = postPaymentContext;

      void dispatchPostPaymentOrder({
        orderId: idOrder,
        gateway: "mercadopago",
        paymentReference: paymentId?.toString() ?? null,
        sales: slcSales,
        shipments: slcShipment,
      }).catch((error) => {
        console.error(
          `[post-payment] Error al despachar orden ${idOrder}:`,
          error instanceof Error ? error.message : error,
        );
      });
    }

    return res.status(200).send("OK");
  } catch (error: any) {
    console.error(error);
    res.status(500).send("Error interno");
  }
};

/** Reutiliza la lógica del webhook cuando el usuario vuelve de MP antes de que llegue la notificación. */
export async function reconcileMercadoPagoPayment(
  paymentId: string,
): Promise<void> {
  const fakeReq = {
    body: { type: "payment", data: { id: paymentId } },
    query: {},
  } as Request;

  const fakeRes = {
    sendStatus: () => fakeRes,
    status: () => ({ send: () => fakeRes }),
  } as unknown as Response;

  await webHookMP(fakeReq, fakeRes);
}

export const getPaymentById = async (req: Request, res: Response) => {
  try {
    const { paymentId, preferenceId } = req.body;
    const authReq = req as { idUser?: number; body: { idUser?: string | number } };
    const idUser =
      authReq.body.idUser ?? authReq.idUser ?? undefined;

    if (!preferenceId && !paymentId) {
      return res.status(400).json({
        ok: false,
        message: "Falta preferenceId o paymentId",
      });
    }

    let slcOrder = null;

    if (preferenceId) {
      slcOrder = await prisma.order.findFirst({
        where: {
          idPreferenceMP: preferenceId.toString(),
          ...(idUser ? { userId: Number(idUser) } : {}),
        },
      });

      if (!slcOrder) {
        slcOrder = await prisma.order.findFirst({
          where: { idPreferenceMP: preferenceId.toString() },
        });
      }
    }

    if (!slcOrder && paymentId) {
      slcOrder = await prisma.order.findFirst({
        where: { idPayMP: paymentId.toString() },
      });
    }

    if (!slcOrder) {
      return res.status(400).json({
        ok: false,
        message: "Orden no encontrada para este pago",
      });
    }

    const resolvedPreferenceId =
      preferenceId?.toString() || slcOrder.idPreferenceMP || null;

    let respPayment: any = null;

    if (paymentId) {
      try {
        const payment = new Payment(sdkMp);
        respPayment = await payment.get({ id: paymentId.toString() });
      } catch (error) {
        console.warn(
          `[Mercado Pago] No se pudo consultar payment_id=${paymentId}. ¿Credenciales de la misma cuenta que creó la preferencia?`,
          error,
        );
      }

      const mpStatus = String(respPayment?.status || "");
      const isApproved = mpStatus === "approved" || mpStatus === "paid";

      if (isApproved && slcOrder.status !== "paid") {
        try {
          await reconcileMercadoPagoPayment(String(paymentId));
          slcOrder =
            (await prisma.order.findFirst({
              where: { idOrder: slcOrder.idOrder },
            })) || slcOrder;
        } catch (error) {
          console.error("[Mercado Pago] reconcile on return failed:", error);
        }
      }
    }

    if (!paymentId || !respPayment) {
      const syntheticStatus =
        slcOrder.status === "paid"
          ? "approved"
          : slcOrder.status === "rejected"
            ? "rejected"
            : "pending";

      return res.status(200).json({
        ok: true,
        data: {
          data: {
            id: slcOrder.idPayMP || paymentId || "",
            status: syntheticStatus,
            transaction_amount: Number(slcOrder.totalAmount),
            date_approved: slcOrder.updatedAt || slcOrder.createdAt,
            date_created: slcOrder.createdAt,
            date_last_updated: slcOrder.updatedAt || slcOrder.createdAt,
            preference_id: resolvedPreferenceId,
            metadata: {
              id_order: Number(slcOrder.idOrder),
              id_user: Number(slcOrder.userId),
              idOrder: Number(slcOrder.idOrder),
              idUser: Number(slcOrder.userId),
            },
            external_reference: String(slcOrder.idOrder),
          },
        },
      });
    }

    const enriched = {
      ...respPayment,
      transaction_amount:
        Number(respPayment.transaction_amount) || Number(slcOrder.totalAmount),
      date_approved:
        respPayment.date_approved ||
        respPayment.date_created ||
        slcOrder.updatedAt ||
        slcOrder.createdAt,
      date_created:
        respPayment.date_created ||
        slcOrder.createdAt,
      date_last_updated:
        respPayment.date_last_updated ||
        respPayment.date_approved ||
        slcOrder.updatedAt ||
        slcOrder.createdAt,
      preference_id:
        getMercadoPagoPaymentPreferenceId(
          respPayment as unknown as Record<string, unknown>,
        ) || resolvedPreferenceId,
      metadata: {
        ...(respPayment.metadata || {}),
        id_order: Number(
          respPayment.metadata?.id_order ??
            respPayment.metadata?.idOrder ??
            slcOrder.idOrder,
        ),
        id_user: Number(
          respPayment.metadata?.id_user ??
            respPayment.metadata?.idUser ??
            slcOrder.userId,
        ),
        idOrder: Number(slcOrder.idOrder),
        idUser: Number(slcOrder.userId),
      },
      external_reference:
        respPayment.external_reference &&
        respPayment.external_reference !== "null"
          ? respPayment.external_reference
          : String(slcOrder.idOrder),
    };

    return res.status(200).json({
      ok: true,
      data: { data: enriched },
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
