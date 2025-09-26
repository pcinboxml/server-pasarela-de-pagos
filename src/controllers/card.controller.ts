import { Response, Request } from "express";
import { prisma } from "./../db/prismaClient";
import apiMP from "./../config/mercadopago";

export const getAllCardUser = async (req: Request, res: Response) => {
  const { idUser } = req.params;
  try {
    const dataCardUser = await prisma.cards.findMany({
      where: {
        userId: Number(idUser),
      },
    });

    return res.status(200).json({
      ok: true,
      message: "ok!",
      data: {
        data: dataCardUser.map((card) => ({
          ...card,
          idRegisterCard: Number(card.idRegisterCard),
          userId: Number(card.userId),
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

export const saveCard = async (req: Request, res: Response) => {
  const { userId, card_token, email, name } = req.body;

  let slcUser = await prisma.users.findUnique({ where: { idUser: userId } });

  if (!slcUser) {
    return res
      .status(400)
      .json({ ok: false, message: "Usuario no encontrado" });
  }

  if (!slcUser.customerId) {
    try {
      // crear customer en Mercado Pago

      const response = await apiMP.post("/v1/customers", {
        email,
        fist_name: name,
      });

      if (response.status == 200) {
        const createCustomer = await prisma.users.update({
          data: {
            customerId: response.data.id,
          },
          where: {
            idUser: userId,
          },
        });

        //Asociar tarjeta a customer
        if (createCustomer) {
          try {
            const asoCardToCustomer = await apiMP.post(
              `/v1/customers/${createCustomer.customerId}/cards`,
              {
                token: card_token,
              }
            );

            const cardData = asoCardToCustomer.data;

            await prisma.cards.create({
              data: {
                userId: userId,
                cardId: cardData.id,
                lastFourDigits: cardData.last_four_digits,
                brand:
                  cardData.payment_method?.name || cardData.payment_method?.id,
                expirationMonth: cardData.expiration_month,
                expirationYear: cardData.expiration_year,
              },
            });

            let slcCardUser = await prisma.cards.findMany({
              where: {
                userId: userId,
              },
            });

            return res.status(200).json({
              ok: true,
              message: "Tarjeta registrada",
              data: {
                data: slcCardUser.map((cardUser) => ({
                  ...cardUser,
                  idRegisterCard: Number(cardUser.idRegisterCard),
                })),
              },
            });
          } catch (error: any) {
            return res.status(500).json({
              ok: false,
              message: "Error al asocial la tarjeta con el customer",
              error: error.message,
            });
          }
        }
      }
    } catch (error: any) {
      return res.status(500).json({
        ok: false,
        message: "Ocurrio un error al crear el customer en mercado pago",
        error: error.message,
      });
    }
  }
};
