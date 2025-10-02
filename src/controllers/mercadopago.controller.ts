import { Request, Response } from "express";
import { clientMp as mp, sdkMp } from "./../config/mercadopago";
import { Payment } from "mercadopago";
import { prisma } from "./../db/prismaClient";
import { mapBrandToPaymentMethodId } from "./../services/utils";

export const saveCard = async (req: Request, res: Response) => {
  try {
    const { cardToken, email, userId, lastFourDigits, expMonth, expYear } =
      req.body;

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

    const slcUser = await prisma.users.findFirst({
      where: {
        email: email,
      },
    });

    if (!slcUser) {
      return res.status(400).json({
        ok: false,
        message: `Usuario no encontrado con el email ${email}`,
      });
    }

    if (!customerId) {
      try {
        const searchResponse = await mp.get("/v1/customers/search", {
          params: { email },
        });

        if (searchResponse && searchResponse.data.results.length > 0) {
          customerId = searchResponse.data.results[0].id;
          await prisma.users.update({
            where: { idUser: Number(userId) },
            data: { customerId },
          });
        } else {
          const customerResponse = await mp.post("/v1/customers", {
            email: email,
            first_name: slcUser.name,
            last_name: slcUser.lastname,
          });

          if (
            customerResponse.status == 200 ||
            customerResponse.status == 201
          ) {
            customerId = customerResponse.data.id;

            await prisma.users.update({
              where: { idUser: Number(userId) },
              data: { customerId },
            });
          }
        }
      } catch (error: any) {
        return res.status(500).json({
          ok: false,
          message: "No se pudo crear el customer en Mercado Pago",
          error: error.message,
          response: error?.response?.data,
        });
      }
    }

    // 3. Crear tarjeta en MP

    const searchCardUser = await mp.get(`/v1/customers/${customerId}/cards`);

    if (
      searchCardUser &&
      (searchCardUser.status == 200 || searchCardUser.status == 201) &&
      searchCardUser.data
    ) {
      const alreadySaved = searchCardUser.data.find(
        (card: any) =>
          card.last_four_digits === lastFourDigits &&
          card.expiration_month === expMonth &&
          card.expiration_year === expYear
      );

      if (alreadySaved) {
        return res.status(400).json({
          ok: false,
          message: "La tarjeta ya está registrada.",
        });
      }

      const cardResponse = await mp.post(`/v1/customers/${customerId}/cards`, {
        token: cardToken,
        customer_id: customerId,
      });

      if (cardResponse.status == 200 || cardResponse.status == 201) {
        const cardData = cardResponse.data;

        // 5. Guardar tarjeta en base de datos
        await prisma.cards.create({
          data: {
            expirationMonth: cardData.expiration_month,
            expirationYear: cardData.expiration_year,
            lastFourDigits: cardData.last_four_digits,
            brand: cardData.payment_method?.name,
            cardId: cardData.id,
            token: cardToken,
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
      } else {
        return res.status(500).json({
          ok: false,
          message: "No se pudo registrar la tarjeta en Mercado Pago",
          error: cardResponse.data,
        });
      }
    }
  } catch (error: any) {
    return res.status(500).json({
      ok: false,
      message: "Error interno del servidor",
      error: error.message,
      response: error?.response?.message || error?.response?.error,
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

    if (!slcUser.customerId) {
      return res.status(200).json({
        ok: false,
        message: "OK!!",
        data: {
          data: [],
        },
      });
    }

    const slcAllCardsUser = await prisma.cards.findMany({
      where: {
        userId: slcUser.idUser,
      },
    });

    return res.status(200).json({
      ok: false,
      message: "OK!!",
      data: {
        data: slcAllCardsUser.map((cu) => ({
          ...cu,

          userId: Number(cu.userId),
          idRegisterCard: Number(cu.idRegisterCard),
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

export const payment = async (req: Request, res: Response) => {
  try {
    const { amount, userId, cardId, installments = 1, token } = req.body;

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
    const payment_method_id = mapBrandToPaymentMethodId(card.brand || "");

    // Validación estricta
    if (!payment_method_id) {
      return res.status(400).json({
        ok: false,
        message: `La marca de la tarjeta "${card.brand}" no es válida o no está soportada.`,
      });
    }

    // const paymentMp = new Payment(sdkMp);

    const paymentResponse = await mp.post(
      "/v1/payments",
      {
        transaction_amount: Number(Number(amount).toFixed(2)),
        token: token,
        installments: installments,
        payment_method_id: payment_method_id,
        payer: {
          email: user.email,
        },
      },
      {
        headers: {
          "X-Idempotency-Key": `${userId}-${new Date().getTime()}`,
        },
      }
    );

    const data = paymentResponse;

    if (data?.status == 200 || data?.status == 201) {
      // 3. Registrar el pago en tu sistema
      const newOrder = await prisma.order.create({
        data: {
          totalAmount: amount,
          gatewayPaymentId: data.data.id?.toString() || "", //idPago
          pay_method:
            data.data.payment_type_id === "credit_card"
              ? "tarjeta_de_credito"
              : "tarjeta_de_debito",
          status:
            data.data.status === "approved"
              ? "paid"
              : data.data.status === "rejected"
              ? "rejected"
              : data.data.status === "cancelled"
              ? "cancelled"
              : data.data.status === "refunded"
              ? "refunded"
              : data.data.status === "in_process"
              ? "pending"
              : "charged_back",
          userId: Number(userId),
          createdAt: new Date(),
        },
      });

      // 4. Devolver respuesta según el estado del pago
      if (data.data.status === "approved") {
        return res.status(200).json({
          ok: true,
          message: "Pago aprobado correctamente.",
          data: newOrder,
        });
      } else if (data.data.status === "in_process") {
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
            reason: data.data.status_detail,
            id: data.data.id,
          },
        });
      }
    }
  } catch (error: any) {
    console.log("error al registrar pago", error);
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

export const getCustomerId = async (req: Request, res: Response) => {
  try {
    const { userId } = req.body;

    if (!userId) {
      return res
        .status(400)
        .json({ ok: false, message: "Faltan campos en el body" });
    }

    const slcCustomerId = await prisma.users.findFirst({
      where: {
        idUser: Number(userId),
      },
    });

    if (!slcCustomerId) {
      return res
        .status(400)
        .json({ ok: false, message: "Usuario no encontrado" });
    }

    return res.status(200).json({
      ok: true,
      message: "OK!",
      data: slcCustomerId.customerId,
    });
  } catch (error: any) {
    return res.status(500).json({
      ok: false,
      message: "Error interno del servidor",
    });
  }
};

export const createToken = async (req: Request, res: Response) => {
  try {
    const { cardId, customerId, securityCode } = req.body;

    if (!cardId || !customerId || !securityCode) {
      return res
        .status(400)
        .json({ ok: false, message: "Faltan campos por enviar en el body" });
    }

    const response = await mp.post("/v1/card_tokens", {
      cardId,
      customerId,
      securityCode,
    });

    if (response.status == 200 || response.status == 201) {
      return res.status(200).json({
        ok: true,
        message: "OK!",
        data: {
          cardId,
          customerId,
          securityCode,
          token: response.data.id,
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
