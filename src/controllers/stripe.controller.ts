import { Request, Response } from "express";
import stripe from "./../config/stripe";
import { prisma } from "./../db/prismaClient";
import { DateTime } from "luxon";
import dotenvFlow from "dotenv-flow";

dotenvFlow.config();
const fechaLocal = DateTime.now().setZone("America/Mexico_City");

export const createOrderCash = async (req: Request, res: Response) => {
  try {
    const { totalAmount, userId, shipping_method } = req.body;

    // 1. Validar datos obligatorios
    if (!totalAmount || !userId || !shipping_method) {
      return res.status(400).json({
        ok: false,
        message: "Faltan campos por enviar en el body",
      });
    }

    // 2. Verificar que el usuario exista
    const slcUser = await prisma.users.findFirst({
      where: { idUser: Number(userId) },
    });

    if (!slcUser) {
      return res.status(404).json({
        ok: false,
        message: "Usuario no encontrado",
      });
    }

    // 3. Crear método de pago con Stripe
    const paymentMethod = await stripe.paymentMethods.create({
      type: "oxxo",
      billing_details: {
        name: `${slcUser.name} ${
          slcUser.lastname == null || slcUser.lastname == ""
            ? ""
            : slcUser.lastname
        }`,
        email: slcUser.email,
      },
    });

    // 4. Crear PaymentIntent con Stripe
    const paymentIntent = await stripe.paymentIntents.create({
      amount: Math.round(totalAmount * 100), // en centavos
      currency: "mxn",
      payment_method: paymentMethod.id,
      payment_method_types: ["oxxo"],
      payment_method_options: {
        oxxo: {
          expires_after_days: 2,
        },
      },
      confirm: true,
      metadata: {
        user_id: slcUser.idUser.toString(),
        created_from: "api",
      },
    });

    // 5. Solo si todo lo anterior fue exitoso, crear la orden en DB

    const order = await prisma.order.create({
      data: {
        createdAt: fechaLocal.toISO(),
        status: "payment_pending",
        pay_method: "oxxo",
        shipping_method: shipping_method,
        totalAmount,
        userId,
        stripePaymentIntentId: paymentIntent.id,
        oxxo_reference:
          paymentIntent.next_action?.oxxo_display_details?.number?.toString()!,
      },
    });

    // 6. Devolver respuesta exitosa
    return res.status(200).json({
      ok: true,
      message: "Orden creada y pago iniciado con éxito",
      data: {
        orderId: Number(order.idOrder),
        payment_intent_id: paymentIntent.id,
        client_secret: paymentIntent.client_secret,
        next_action: paymentIntent.next_action,
      },
    });
  } catch (error: any) {
    console.error("Error en createOrder:", error);

    return res.status(500).json({
      ok: false,
      message: "Error interno del servidor",
      error: error.message || "Ocurrió un error inesperado",
    });
  }
};

export const getOrderCash = async (req: Request, res: Response) => {
  try {
    const { idOrder, idUser } = req.body;

    if (!idOrder || !idUser) {
      return res.status(400).json({
        ok: false,
        message: "Faltan campos por agregar",
      });
    }

    const slcOrder = await prisma.order.findFirst({
      where: {
        userId: Number(idUser),
        idOrder: idOrder,
      },
    });

    if (!slcOrder) {
      return res.status(400).json({
        ok: false,
        message: "Orden no encontrada",
      });
    }

    const paymentIntent = await stripe.paymentIntents.retrieve(
      slcOrder.stripePaymentIntentId || ""
    );

    if (paymentIntent) {
      return res.status(200).json({
        ok: true,
        message: "ok!",
        data: {
          data: {
            idOrder: idOrder,
            number: slcOrder.oxxo_reference,
            ...paymentIntent,
          },
        },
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

export const weebHook = async (req: Request, res: Response) => {
  try {
    const sig = req.headers["stripe-signature"];

    let event;

    try {
      event = stripe.webhooks.constructEvent(
        req.body,
        sig || "",
        process.env.STRIPE_WEBHOOK_SECRET || ""
      );
    } catch (err: any) {
      return res.status(400).send(`Webhook Error: ${err.message}`);
    }

    //Manejar eventos relevantes
    if (event.type === "payment_intent.succeeded") {
      const paymentIntent = event.data.object;
      const stripePaymentIntentId = paymentIntent.id;
      console.log(stripePaymentIntentId);

      if (stripePaymentIntentId) {
        let slcOrder = await prisma.order.findFirst({
          where: {
            stripePaymentIntentId: stripePaymentIntentId,
          },
        });

        if (!slcOrder) {
          return res
            .status(400)
            .json({ ok: false, message: "orden no encontrada" });
        }
        await prisma.order.update({
          data: {
            status: "paid",
          },

          where: {
            idOrder: slcOrder.idOrder,
            stripePaymentIntentId: stripePaymentIntentId,
          },
        });
      }
    } else if (event.type === "payment_intent.payment_failed") {
      console.log("❌ Payment failed.");
    }

    return res.status(200).json({ ok: true, message: "Pagado" });
  } catch (error: any) {
    return res.status(500).json({
      ok: false,
      message: "Error interno del servidor",
      error: error.message,
    });
  }
};
