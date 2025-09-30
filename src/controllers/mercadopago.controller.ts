import { Request, Response } from "express";
import mp from "./../config/mercadopago";
import { prisma } from "./../db/prismaClient";

export const saveCard = async (req: Request, res: Response) => {
  try {
    const { cardToken, email, userId } = req.body;

    if (!userId || !cardToken || !email) {
      return res.status(400).json({
        ok: false,
        message: "Faltan campos requeridos: cardToken, email o userId",
      });
    }

    // 1. Buscar usuario
    const user = await prisma.users.findUnique({
      where: { idUser: Number(userId) },
    });

    if (!user || user.email !== email) {
      return res.status(404).json({
        ok: false,
        message: "Usuario no encontrado o email incorrecto",
      });
    }

    // 2. Crear customer si no existe
    let customerId = user.customerId;

    if (!customerId) {
      const customerResponse = await mp.post("/v1/customers", { email });

      if (customerResponse.status !== 200) {
        return res.status(500).json({
          ok: false,
          message: "No se pudo crear el customer en Mercado Pago",
          error: customerResponse.data,
        });
      }

      customerId = customerResponse.data.id;

      await prisma.users.update({
        where: { idUser: Number(userId) },
        data: { customerId },
      });
    }

    // 3. Crear tarjeta en MP
    const cardResponse = await mp.post(`/v1/customers/${customerId}/cards`, {
      cardToken,
      customer_id: customerId,
    });

    if (cardResponse.status !== 200) {
      return res.status(500).json({
        ok: false,
        message: "No se pudo registrar la tarjeta en Mercado Pago",
        error: cardResponse.data,
      });
    }

    const cardData = cardResponse.data;

    // 4. Verificar si la tarjeta ya fue registrada (por ID único de MP)
    const existingCard = await prisma.cards.findFirst({
      where: {
        cardId: cardData.id,
        userId: Number(userId),
      },
    });

    if (existingCard) {
      return res.status(400).json({
        ok: false,
        message: "La tarjeta ya está registrada para este usuario",
      });
    }

    // 5. Guardar tarjeta en base de datos
    await prisma.cards.create({
      data: {
        expirationMonth: cardData.expiration_month,
        expirationYear: cardData.expiration_year,
        lastFourDigits: cardData.last_four_digits,
        brand: cardData.payment_method?.name,
        cardId: cardData.id,
        userId: Number(userId),
      },
    });

    // 6. Devolver todas las tarjetas del usuario
    const userCards = await prisma.cards.findMany({
      where: { userId: Number(userId) },
      orderBy: { idRegisterCard: "desc" },
    });

    return res.status(200).json({
      ok: true,
      message: "Tarjeta guardada con éxito",
      data: {
        data: userCards.map((card) => ({
          idRegisterCard: Number(card.idRegisterCard),
          userId: Number(card.userId),
          expirationMonth: card.expirationMonth,
          expirationYear: card.expirationYear,
          lastFourDigits: card.lastFourDigits,
          brand: card.brand,
          cardId: card.cardId,
        })),
      },
    });
  } catch (error: any) {
    console.error("Error en saveCard:", error);

    return res.status(500).json({
      ok: false,
      message: "Error interno del servidor",
      error: error.message || "Unknown error",
    });
  }
};

export const getCardByUser = async (req: Request, res: Response) => {
  try {
    const { userId } = req.body;

    if (!userId) {
      return res
        .status(400)
        .json({ ok: false, message: "Faltan campos por enviar" });
    }

    const slcUser = await prisma.users.findFirst({
      where: {
        idUser: Number(userId),
      },
    });

    if (!slcUser) {
      return res
        .status(400)
        .json({ ok: false, message: "Usuario no encontrado" });
    }

    const recordCards = await mp.get(
      `/v1/customers/${slcUser.customerId}/cards`
    );

    return res.status(200).json({
      ok: false,
      message: "OK!!",
      data: {
        data: recordCards,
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

export const payment = async (req: Request, res: Response) => {
  try {
    const {
      amount,
      currency = "MXN",
      userId,
      cardId,
      installments = 1,
    } = req.body;

    if (!userId || !amount || !cardId) {
      return res.status(400).json({
        ok: false,
        message: "Faltan campos requeridos: amount, cardId",
      });
    }

    // 1. Validar que el usuario y la tarjeta existan y estén relacionadas
    const user = await prisma.users.findUnique({
      where: { idUser: Number(userId) },
    });

    if (!user || !user.customerId) {
      return res.status(404).json({
        ok: false,
        message: "Usuario no válido o sin customerId registrado",
      });
    }

    const card = await prisma.cards.findFirst({
      where: {
        cardId,
        userId: Number(userId),
      },
    });

    if (!card) {
      return res.status(404).json({
        ok: false,
        message: "La tarjeta no existe o no pertenece al usuario",
      });
    }

    // 2. Realizar el pago con la tarjeta guardada
    const paymentData = {
      transaction_amount: Number(amount),
      installments: Number(installments),
      payer: {
        type: "customer",
        id: user.customerId,
      },
      payment_method_id: card.brand?.toLowerCase(), // Ej: "visa", "master"
      token: null,
      payment_method_option_id: cardId, // el ID de la tarjeta guardada
    };

    const paymentResponse = await mp.post("/v1/payments", paymentData);

    const data = paymentResponse.data;

    // 3. Registrar el pago en tu sistema
    const newOrder = await prisma.order.create({
      data: {
        totalAmount: amount,
        gatewayPaymentId: data.id.toString(),
        pay_method:
          data.payment_type_id === "credit_card"
            ? "tarjeta_de_credito"
            : "tarjeta_de_debito",
        status:
          data.status === "approved"
            ? "paid"
            : data.status === "rejected"
            ? "rejected"
            : data.status === "cancelled"
            ? "cancelled"
            : data.status === "refunded"
            ? "refunded"
            : data.status === "in_process"
            ? "pending"
            : "charged_back",
        userId: Number(userId),
      },
    });

    // 4. Devolver respuesta según el estado del pago
    if (data.status === "approved") {
      return res.status(200).json({
        ok: true,
        message: "Pago aprobado correctamente.",
        data: newOrder,
      });
    } else if (data.status === "in_process") {
      return res.status(202).json({
        ok: true,
        message: "El pago está en proceso de validación.",
        data: newOrder,
      });
    } else {
      return res.status(400).json({
        ok: false,
        message: "El pago fue rechazado o cancelado.",
        data: {
          status: data.status,
          reason: data.status_detail,
          id: data.id,
        },
      });
    }
  } catch (error: any) {
    console.error("Error en payment:", error);

    return res.status(500).json({
      ok: false,
      message: "Error interno al procesar el pago",
      error: error.message,
    });
  }
};

export const cancelledPayAndRefun = async (req: Request, res: Response) => {
  try {
    const { gatewayPaymentId, amount, reason, userId } = req.body;

    if (!gatewayPaymentId) {
      return res.status(400).json({
        ok: false,
        message: "Falta el ID del pago (idPay)",
      });
    }

    // 1. Buscar la orden y validar que pertenece al usuario
    const order = await prisma.order.findFirst({
      where: {
        gatewayPaymentId: gatewayPaymentId.toString(),
        userId: Number(userId),
      },
    });

    if (!order) {
      return res.status(404).json({
        ok: false,
        message: "No se encontró la orden para este usuario",
      });
    }

    // 2. Obtener el estado actual del pago desde MP
    const paymentResponse = await mp.get(`/v1/payments/${gatewayPaymentId}`);
    const paymentData = paymentResponse.data;

    const paymentStatus = paymentData.status;

    // 3. Si el pago aún no fue aprobado, se puede cancelar directamente
    if (paymentStatus === "in_process" || paymentStatus === "pending") {
      const cancelResponse = await mp.put(`/v1/payments/${gatewayPaymentId}`, {
        status: "cancelled",
      });

      if (cancelResponse.status === 200) {
        return res.status(200).json({
          ok: true,
          message:
            "El pago fue cancelado correctamente (aún no estaba aprobado).",
        });
      } else {
        return res.status(400).json({
          ok: false,
          message: "No se pudo cancelar el pago pendiente.",
        });
      }
    }

    // 4. Si el pago fue aprobado, se debe hacer reembolso
    if (paymentStatus === "approved") {
      const refundBody = amount ? { amount: Number(amount) } : {};

      const refundResponse = await mp.post(
        `/v1/payments/${gatewayPaymentId}/refunds`,
        refundBody
      );

      const refundData = refundResponse.data;

      if (refundResponse.status === 200) {
        await prisma.refunds.create({
          data: {
            amount: refundData.amount,
            orderId: order.idOrder,
            gatewayRefundId: refundData.id,
            reason: reason || "Sin motivo",
            status:
              refundData.status === "approved"
                ? "succeeded"
                : refundData.status === "pending"
                ? "pending"
                : "failed",
          },
        });

        if (refundData.status === "approved") {
          return res.status(200).json({
            ok: true,
            message:
              "Reembolso procesado correctamente. El monto será devuelto a la tarjeta original en un plazo de 5 a 10 días habiles.",
          });
        } else {
          return res.status(400).json({
            ok: false,
            message: "El reembolso fue solicitado pero no está aprobado aún.",
            data: refundData,
          });
        }
      } else {
        return res.status(400).json({
          ok: false,
          message: "Error al procesar el reembolso con Mercado Pago",
          error: refundResponse.data,
        });
      }
    }

    // 5. Si el estado del pago no permite cancelar ni reembolsar
    return res.status(400).json({
      ok: false,
      message: `El pago no puede ser cancelado ni reembolsado en su estado actual: ${paymentStatus}`,
    });
  } catch (error: any) {
    console.error("Error en cancelAndRefundPayment:", error);

    return res.status(500).json({
      ok: false,
      message: "Error interno del servidor",
      error: error.message,
    });
  }
};
