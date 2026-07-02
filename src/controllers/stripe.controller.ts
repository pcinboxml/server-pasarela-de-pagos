import { Request, Response } from "express";
import stripe from "./../config/stripe";
import { prisma } from "./../db/prismaClient";
import { DateTime } from "luxon";
import dotenv from "dotenv";
import { parseBigInts } from "./../services/utils";
import { querySales } from "./../query/sales.query";
import { sendEmail } from "./../services/utils";
import { emitToEvent, emitEvent } from "./../socket/socket.handler";
import {
  validatePickupPaymentAmount,
  validateSimpleShippingPayment,
} from "../services/shippingCalculation.service";
dotenv.config({ path: ".env.prod" });
const fechaLocal = DateTime.now().setZone("America/Mexico_City");

export const createOrderCash = async (req: Request, res: Response) => {
  try {
    const {
      totalAmount,
      userId,
      shipping_method,
      dataProduct,
      idAddress,
      requiredFactura,
    } = req.body;

    // 1. Validar datos obligatorios
    if (!totalAmount || !userId || !shipping_method || !dataProduct) {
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

    const amountValidation = await validateSimpleShippingPayment(
      Number(totalAmount),
      dataProduct,
      Number(userId),
      {
        shipping_method,
        idAddress: idAddress != 0 ? Number(idAddress) : null,
        wantsInsurance: "no",
      },
    );

    if (!amountValidation.ok) {
      return res.status(400).json({
        ok: false,
        message: amountValidation.message,
      });
    }

    const trustedProducts = amountValidation.dataProduct ?? dataProduct;
    const validatedAmount = amountValidation.expectedAmount ?? Number(totalAmount);

    // 3. Crear método de pago con Stripe
    const paymentMethod = await stripe.paymentMethods.create({
      type: "oxxo",
      billing_details: {
        name: `${slcUser.name} ${
          slcUser.lastname == null || slcUser.lastname == ""
            ? ` ${slcUser.email}`
            : slcUser.lastname
        }`,
        email: slcUser.email,
      },
    });

    // 4. Crear PaymentIntent con Stripe
    const paymentIntent = await stripe.paymentIntents.create({
      amount: Math.round(validatedAmount * 100), // en centavos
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
        totalAmount: validatedAmount,
        userId,
        stripePaymentIntentId: paymentIntent.id,
        paidAtOxxo: 0,
        oxxo_reference:
          paymentIntent.next_action?.oxxo_display_details?.number?.toString()!,
        requiredFactura: requiredFactura == true ? 1 : 0,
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

    const slcCart = await prisma.carts.findFirst({
      where: {
        userId: Number(userId),
      },
    });

    await prisma.cart_items.updateMany({
      where: {
        carId: slcCart!.idCart,
        productId: {
          in: trustedProducts.map((item: any) => Number(item.idProduct)),
        },
      },
      data: {
        active: 0,
        quantity: 0,
      },
    });

    const createShipement = await prisma.shipments.create({
      data: {
        orderId: Number(order.idOrder),
        status: "procesando",
        createdAt: new Date(),
        addressId: idAddress != 0 ? Number(idAddress) : null,
      },
    });

    const slcAddress = await prisma.addresses.findFirst({
      where: {
        userId: userId,
        idAddress: idAddress,
      },
    });

    emitEvent("newOrder", {
      idUser: Number(userId),
      idShipment: Number(createShipement.idShipment),
      idOrder: Number(order.idOrder),
      name: `${slcUser.name} ${
        slcUser.lastname == null ? "" : slcUser.lastname
      }`,
      method_pay: "oxxo",
      products: trustedProducts.map((item: any) => ({
        quantity: Number(item.quantity),
        description: item.description,
        productName: item.name,
      })),
      totalAmount: validatedAmount,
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
      requiredFactura: requiredFactura == true ? 1 : 0,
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

        if (slcOrder.paidAtOxxo == 1) {
          return res.status(400).json({
            ok: false,
            message: "La orden " + slcOrder.idOrder + " ya fue pagada",
          });
        }

        const slcSales = await prisma.sales.findMany({
          where: {
            orderId: slcOrder.idOrder,
          },
        });

        if (!slcSales) {
          return res.status(400).json({
            ok: false,
            message: `Ventas no encontradas mediante el idOrder ${slcOrder.idOrder}`,
          });
        }

        const updateOrder = await prisma.order.update({
          data: {
            status: "paid",
            paidAtOxxo: 1,
          },

          where: {
            idOrder: slcOrder.idOrder,
            stripePaymentIntentId: stripePaymentIntentId,
          },
        });

        if (updateOrder.status == "paid") {
          await prisma.sales.updateMany({
            data: {
              status: "paid",
            },
            where: {
              userId: Number(slcOrder.userId),
              orderId: { in: slcSales.map((sale) => Number(sale.orderId)) },
              idSale: {
                in: slcSales.map((sale) => Number(sale.idSale)),
              },
            },
          });

          await Promise.all(
            slcSales.map((sale) =>
              prisma.products.update({
                where: {
                  idProduct: Number(sale.productId),
                  stock: {
                    gte: Number(sale.quantity!),
                  },
                },
                data: {
                  stock: {
                    decrement: Number(sale.quantity!),
                  },
                },
              })
            )
          );

          emitEvent("paidOxxo", {
            idOrder: Number(slcOrder.idOrder),
            idUser: Number(slcOrder.userId),
            status: "paid",
          });

          return res.status(200).json({ ok: true, message: "Pagado" });
        } else {
          await prisma.sales.updateMany({
            data: {
              status:
                updateOrder.status == "cancelled"
                  ? "cancelled"
                  : updateOrder.status == "pending"
                  ? "pending"
                  : updateOrder.status == "rejected"
                  ? "failed"
                  : "failed",
            },
            where: {
              userId: Number(slcOrder.userId),
              orderId: { in: slcSales.map((sale) => Number(sale.orderId)) },
              idSale: {
                in: slcSales.map((sale) => Number(sale.idSale)),
              },
            },
          });

          emitEvent("paidOxxo", {
            idOrder: Number(updateOrder.idOrder),
            idUser: Number(updateOrder.userId),
            status: updateOrder.status,
          });

          return res.status(400).json({ ok: true, message: "Error al pagar" });
        }
      }
    } else if (event.type === "payment_intent.payment_failed") {
      const paymentIntent = event.data.object;
      const stripePaymentIntentId = paymentIntent.id;

      const errorPayment = paymentIntent.last_payment_error;

      const slcUser = await prisma.order.findFirst({
        where: {
          stripePaymentIntentId: stripePaymentIntentId,
        },
        include: {
          users: true,
        },
      });

      if (!slcUser) {
        return res.status(400).json({
          ok: false,
          message: "Usuario no encontrado",
        });
      }

      sendEmail(
        "Error en el pago",
        `El usuario ${slcUser.users.email} no pudo realizar el pago de la orden ${slcUser.idOrder}.
        Error: ${errorPayment}
        `
      );
    } else if (event.type === "payment_intent.canceled") {
      const paymentIntent = event.data.object;

      const stripePaymentIntentId = paymentIntent.id;

      const slcUser = await prisma.order.findFirst({
        where: {
          stripePaymentIntentId: stripePaymentIntentId,
        },
        include: {
          users: true,
        },
      });

      if (!slcUser) {
        return res.status(400).json({
          ok: false,
          message: "Usuario no encontrado",
        });
      }

      if (paymentIntent.cancellation_reason === "expired") {
        sendEmail(
          "Error en el pago",
          `El código ${slcUser.oxxo_reference} del usuario ${slcUser.users.email} ya expiró`
        );
        return;
      } else {
        sendEmail(
          "Pago cancelado",
          `El pago fue cancelado por la razon: ${paymentIntent.cancellation_reason}`
        );
        return;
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

export const saveCard = async (req: Request, res: Response) => {
  try {
    const { userId, paymentMethodId } = req.body;

    if (!userId || !paymentMethodId) {
      return res
        .status(400)
        .json({ ok: false, message: "Faltan userId o paymentMethodId" });
    }

    const slcUser = await prisma.users.findFirst({
      where: { idUser: Number(userId) },
    });

    if (!slcUser) {
      return res
        .status(400)
        .json({ ok: false, message: "Usuario no encontrado" });
    }

    // 1) Obtener o crear customer en Stripe
    let customerId = slcUser.customerId;

    if (customerId == "" || customerId == null) {
      const customer = await stripe.customers.create({
        name: `${slcUser.name} ${slcUser.lastname ?? ""}`.trim(),
        email: slcUser.email,
      });
      customerId = customer.id;

      // Guardar customerId en tu BD
      await prisma.users.update({
        where: { idUser: Number(userId) },
        data: { customerId: customer.id },
      });
    }

    const pm = await stripe.paymentMethods.retrieve(paymentMethodId);

    if (pm.customer && pm.customer !== customerId) {
      // Caso inusual: el PaymentMethod está ligado a otro customer
      return res.status(400).json({
        ok: false,
        message: "El método de pago ya está asociado a otro cliente en Stripe.",
      });
    }

    // 3) Si no está adjunto, adjuntarlo
    if (!pm.customer) {
      await stripe.paymentMethods.attach(paymentMethodId, {
        customer: customerId,
      });
    }

    // 4) Opcional: establecer como método por defecto para facturación
    // await stripe.customers.update(customerId, { invoice_settings: { default_payment_method: paymentMethodId }});

    // 5) Recuperar nuevamente el pm (o usar el retrieved pm combinado) para datos no sensibles
    const paymentMethod = await stripe.paymentMethods.retrieve(paymentMethodId);

    const last4 = paymentMethod.card?.last4 ?? null;
    const brand = paymentMethod.card?.brand ?? null;
    const exp_month = paymentMethod.card?.exp_month ?? null;
    const exp_year = paymentMethod.card?.exp_year ?? null;

    const isExistCard = await prisma.cards.findFirst({
      where: {
        userId: Number(userId),
        lastFourDigits: last4,
        active: 1,
      },
    });

    if (isExistCard) {
      return res.status(400).json({
        ok: false,
        message: `Ya existe una tarjeta registrada con los ultimos digitos de ${last4}`,
      });
    }

    // 6) Guardar en tu BD SOLO datos no sensibles
    await prisma.cards.create({
      data: {
        cardId: paymentMethodId,
        userId: Number(userId),
        lastFourDigits: last4 ?? "",
        brand: brand ?? "",
        expirationMonth: exp_month ? exp_month : null,
        expirationYear: exp_year ? exp_year : null,
      },
    });

    const getAllCardByUser = await prisma.cards.findMany({
      where: {
        userId: Number(userId),
        active: 1,
      },
    });

    return res.status(200).json({
      ok: true,
      message: "Tarjeta guardada correctamente",
      data: {
        data: getAllCardByUser.map((cUser) => ({
          ...cUser,
          idRegisterCard: Number(cUser.idRegisterCard),
          userId: Number(cUser.userId),
        })),
      },
    });
  } catch (error: any) {
    if (error?.raw?.message) {
      return res.status(400).json({ ok: false, message: error.raw.message });
    }
    return res.status(500).json({
      ok: false,
      message: "Error interno del servidor",
      error: error.message,
    });
  }
};
export const getCardByUser = async (req: Request, res: Response) => {
  try {
    const { userId } = req.body;

    if (!userId) {
      return res
        .status(400)
        .json({ ok: false, message: "Faltan campos por enviar en el body" });
    }

    const getAllCardByUser = await prisma.cards.findMany({
      where: {
        userId: Number(userId),
        active: 1,
      },
    });

    return res.status(200).json({
      ok: true,
      message: "OK!",
      data: {
        data: getAllCardByUser.map((cUser) => ({
          ...cUser,
          idRegisterCard: Number(cUser.idRegisterCard),
          userId: Number(cUser.userId),
        })),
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

export const paymentWithCard = async (req: Request, res: Response) => {
  try {
    const {
      userId,
      paymentMethodId,
      amount,
      currency = "mxn",
      optionEnvio,
      idAddress,
      dataProduct,
      requiredFactura,
    } = req.body;

    const user = await prisma.users.findUnique({
      where: { idUser: Number(userId) },
    });

    if (!user || !user.customerId) {
      return res.status(404).json({
        ok: false,
        message: "Usuario no encontrado o sin customerId de Stripe",
      });
    }

    if (!dataProduct?.length) {
      return res.status(400).json({
        ok: false,
        message: "Faltan productos en la compra",
      });
    }

    const amountValidation = await validateSimpleShippingPayment(
      Number(amount),
      dataProduct,
      Number(userId),
      {
        shipping_method: optionEnvio ?? "sucursal",
        idAddress: idAddress == 0 ? null : Number(idAddress),
        wantsInsurance: "no",
      },
    );

    if (!amountValidation.ok) {
      return res.status(400).json({
        ok: false,
        message: amountValidation.message,
      });
    }

    const trustedProducts = amountValidation.dataProduct ?? dataProduct;
    const validatedAmount = amountValidation.expectedAmount ?? Number(amount);

    // 2. Crear orden en la base de datos (status: 'pending')
    const order = await prisma.order.create({
      data: {
        userId: user.idUser,
        totalAmount: validatedAmount,
        status: "payment_pending",
        shipping_method: optionEnvio,
        pay_method: "tarjeta_de_debito",
        createdAt: new Date(),
        paidAtOxxo: null,
        requiredFactura: requiredFactura == true ? 1 : 0,
      },
    });

    // 3. Crear PaymentIntent con la tarjeta guardada
  const paymentIntent = await stripe.paymentIntents.create({
      amount: Math.round(validatedAmount * 100),
      currency,
      customer: user.customerId,
      payment_method: paymentMethodId,
      off_session: true,
      confirm: true,
      metadata: {
        orderId: order.idOrder.toString(),
        userId: user.idUser.toString(),
      },
    });

    // if (paymentIntent.status === "succeeded") {
    // 4. Si el pago fue exitoso, actualizar la orden a "paid"
    await prisma.order.update({
      where: { idOrder: order.idOrder },
      data: {
        status:
          paymentIntent.status === "succeeded"
            ? "paid"
            : paymentIntent.status === "requires_action"
            ? "charged_back"
            : "rejected",
        stripePaymentIntentId: paymentIntent.id,
        createdAt: new Date(),
      },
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
    });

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
      method_pay: "tarjeta_de_debito",
      products: trustedProducts?.map((item: any) => ({
        quantity: Number(item.quantity ?? 1),
        description: item.description,
        productName: item.name,
      })),
      totalAmount: validatedAmount,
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
      statusPay:
        paymentIntent.status === "succeeded"
          ? "paid"
          : paymentIntent.status === "requires_action"
          ? "charged_back"
          : "rejected",
      statusShip: "procesando",
      requiredFactura: requiredFactura == true ? 1 : 0,
    });

    return res.status(paymentIntent.status === "succeeded" ? 200 : 400).json({
      ok: true,
      message:
        paymentIntent.status === "succeeded"
          ? "Pago realizado correctamente"
          : "Error al hacer el pago, intentelo de nuevo",
      data: {
        orderId: Number(order.idOrder),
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

export const paymentInSucursal = async (req: Request, res: Response) => {
  try {
    const { userId, amount, dataCart, methodPay } = req.body;

    const slcUser = await prisma.users.findFirst({
      where: { idUser: Number(userId) },
    });

    if (!slcUser) {
      return res.status(404).json({
        ok: false,
        message: "Usuario no encontrado o sin customerId de Stripe",
      });
    }

    if (!dataCart?.length) {
      return res.status(400).json({
        ok: false,
        message: "Faltan productos en la compra",
      });
    }

    const amountValidation = await validatePickupPaymentAmount(
      Number(amount),
      dataCart,
      Number(userId),
    );

    if (!amountValidation.ok) {
      return res.status(400).json({
        ok: false,
        message: amountValidation.message,
      });
    }

    const trustedProducts = amountValidation.dataProduct ?? dataCart;
    const validatedAmount = amountValidation.expectedAmount ?? Number(amount);

    const order = await prisma.order.create({
      data: {
        userId: slcUser.idUser,
        totalAmount: validatedAmount,
        status: "payment_pending",
        pay_method:
          methodPay == "efectivo_al_recoger"
            ? "efectivo_sucursal"
            : "tarjeta_sucursal",
        createdAt: new Date(),
      },
    });

    if (order) {
      await prisma.sales.createMany({
        data: trustedProducts.map((product: any) => ({
          userId: Number(slcUser.idUser),
          productId: Number(product.idProduct),
          orderId: Number(order.idOrder),
          quantity: Number(product.quantity),
          total:
            Number(product.price) * Number(product.quantity),
          status: "pending",
        })),
      });

      const slcCart = await prisma.carts.findFirst({
        where: {
          userId: Number(userId),
        },
      });

      if (!slcCart) {
        return res
          .status(400)
          .json({ ok: false, message: "Carrito no encontrado" });
      }

      await prisma.cart_items.updateMany({
        where: {
          carId: slcCart.idCart,
          productId: {
            in: trustedProducts.map((item: any) => Number(item.idProduct)),
          },
        },
        data: {
          active: 0,
          quantity: 0,
        },
      });

      const createShipment = await prisma.shipments.create({
        data: {
          orderId: Number(order.idOrder),
          status: "procesando",
          createdAt: new Date(),
          addressId: null,
        },
      });

      emitEvent("newOrder", {
        idUser: Number(userId),
        idShipment: Number(createShipment?.idShipment),
        idOrder: Number(order.idOrder),
        name: `${slcUser?.name} ${
          slcUser?.lastname == null ? "" : slcUser.lastname
        }`,
        method_pay:
          methodPay == "efectivo_al_recoger"
            ? "efectivo_sucursal"
            : "tarjeta_sucursal",
        products: trustedProducts?.map((item: any) => ({
          quantity: Number(item.quantity),
          description: item.description,
          productName: item.name,
        })),
        totalAmount: validatedAmount,
        address: "",
        statusPay: "payment_pending",
        statusShip: "procesando",
      });

      return res.status(200).json({
        ok: true,
        message: "OK!",
        data: {
          orderId: Number(order.idOrder),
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

export const cancelledCompra = async (req: Request, res: Response) => {
  try {
    const { idOrder, userId, stripePaymentIntentId } = req.body;

    if (!idOrder || !userId) {
      return res.status(400).json({
        ok: false,
        message: "Faltan campos obligarorios por enviar en el body json",
      });
    }

    if (stripePaymentIntentId) {
      const paymentIntent = await stripe.paymentIntents.retrieve(
        stripePaymentIntentId
      );
      const slcSales = await prisma.sales.findMany({
        where: {
          orderId: idOrder,
        },
      });

      // ✅ Verifica el tipo de método de pago (ej: 'card', 'oxxo', etc.)
      const paymentMethodType = paymentIntent.payment_method_types[0];

      // ✅ Si el método NO es tarjeta, cancelar solo en base de datos (no refund)
      if (paymentMethodType !== "card") {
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

        const history = await prisma.$queryRawUnsafe(
          querySales({ idUser: userId })
        );

        emitEvent("cancelledCompra", {
          idOrder: Number(idOrder),
          idUser: Number(userId),
          status: "cancelado",
        });

        return res.status(200).json({
          ok: true,
          message:
            "Compra cancelada correctamente (sin reembolso, método en efectivo)",
          data: {
            data: history ? parseBigInts(history) : [],
          },
        });
      }

      // ✅ Si es tarjeta, verificar estado del Intent y cancelar o reembolsar
      if (
        paymentIntent.status === "requires_payment_method" ||
        paymentIntent.status === "requires_capture" ||
        paymentIntent.status === "requires_confirmation" ||
        paymentIntent.status === "requires_action" ||
        paymentIntent.status === "processing"
      ) {
        //await stripe.paymentIntents.cancel(stripePaymentIntentId);

        if (!slcSales) {
          return res.status(400).json({
            ok: false,
            message: `Ventas no encontradas mediante el idOrder ${idOrder}`,
          });
        }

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
            orderId: { in: slcSales.map((sale) => Number(sale.orderId)) },
            idSale: {
              in: slcSales.map((sale) => Number(sale.idSale)),
            },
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

        const history = await prisma.$queryRawUnsafe(
          querySales({ idUser: userId })
        );

        emitEvent("cancelledCompra", {
          idOrder: Number(idOrder),
          idUser: Number(userId),
          status: "cancelado",
        });

        return res.status(200).json({
          ok: true,
          message: "PaymentIntent cancelado correctamente",
          data: {
            data: history ? parseBigInts(history) : [],
          },
        });
      }

      // ✅ Si el pago ya fue completado, hacer reembolso
      if (paymentIntent.status === "succeeded") {
        const refund = await stripe.refunds.create({
          payment_intent: stripePaymentIntentId,
        });

        const slcSales = await prisma.sales.findMany({
          where: {
            orderId: idOrder,
          },
        });

        if (!slcSales) {
          return res.status(400).json({
            ok: false,
            message: `Ventas no encontradas mediante el idOrder ${idOrder}`,
          });
        }

        if (!refund) {
          return res.status(400).json({
            ok: false,
            message: "No se pudo realizar el reembolso",
          });
        }

        await prisma.order.update({
          where: { idOrder: Number(idOrder) },
          data: {
            status: "refunded",
            updatedAt: new Date(),
          },
        });

        await prisma.sales.updateMany({
          data: {
            status: "cancelled",
            createdAt: new Date(),
          },
          where: {
            idSale: { in: slcSales.map((s) => Number(s.idSale)) },
            orderId: Number(idOrder),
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

        const history = await prisma.$queryRawUnsafe(
          querySales({ idUser: userId })
        );

        emitEvent("cancelledCompra", {
          idOrder: Number(idOrder),
          idUser: Number(userId),
          status: "cancelado",
        });

        return res.status(200).json({
          ok: true,
          message: "Compra cancelada y reembolsada correctamente",
          data: {
            data: history ? parseBigInts(history) : [],
          },
        });
      }

      // ❌ Si el estado no es manejable
      return res.status(400).json({
        ok: false,
        message: `No se puede cancelar ni reembolsar el pago con estado: ${paymentIntent.status}`,
      });
    } else {
      // ❌ No hay Stripe PaymentIntent ID
      return res.status(400).json({
        ok: false,
        message: "No se proporcionó el ID del PaymentIntent de Stripe",
      });
    }
  } catch (error) {
    console.error("Error en cancelledCompra:", error);

    return res.status(500).json({
      ok: false,
      message: "Error interno del servidor",
      error: error instanceof Error ? error.message : error,
    });
  }
};

export const updateStatusShipByOrden = async (req: Request, res: Response) => {
  try {
    const { idOrder, status, idUser } = req.body;

    if (!idOrder) {
      return res.status(400).json({
        ok: false,
        message: "Falta la prop de idOrder en el body json",
      });
    }

    const slcShipment = await prisma.shipments.findFirst({
      where: {
        orderId: Number(idOrder),
      },
    });

    if (!slcShipment) {
      return res
        .status(400)
        .json({
          ok: false,
          message: "Shipment no encontrado por orden " + idOrder,
        });
    }

    await prisma.shipments.update({
      data: {
        status,
        createdAt: new Date(),
      },
      where: {
        idShipment: Number(slcShipment?.idShipment),
      },
    });

    emitToEvent(String(idUser), "changeStatusShipment", {
      idShipment: Number(slcShipment?.idShipment),
      status,
    });

    return res.status(200).json({
      ok: true,
      message: "Estatus actualizado",
      data: {
        data: {
          idShipment: Number(slcShipment?.idShipment),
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

export const removeCardByUser = async (req: Request, res: Response) => {
  try {
    const { idUser, pmIdCard } = req.body;

    if (!idUser || !pmIdCard) {
      return res.status(400).json({
        ok: false,
        message: "Faltan campos por enviar en el body",
      });
    }

    const slcPmidCard = await prisma.cards.findFirst({
      where: {
        cardId: pmIdCard,
      },
    });

    if (!slcPmidCard) {
      return res.status(400).json({
        ok: false,
        message: `Tarjeta no encontrada`,
      });
    }

    const removeCard = await stripe.paymentMethods.detach(slcPmidCard.cardId!);

    if (removeCard) {
      await prisma.cards.update({
        where: {
          idRegisterCard: slcPmidCard.idRegisterCard,
        },
        data: {
          active: 0,
        },
      });

      const slcAllCardByIdUser = await prisma.cards.findMany({
        where: {
          userId: Number(idUser),
          active: 1,
        },
      });

      return res.status(200).json({
        ok: true,
        message: "OK!",
        data: {
          data: slcAllCardByIdUser.map((item) => ({
            ...item,
            idRegisterCard: Number(item.idRegisterCard),
            userId: Number(item.userId),
          })),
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
