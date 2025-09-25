import { Request, Response } from "express";
import mercadoPagoService from "./../config/mercadopago";

export const createPreference = async (req: Request, res: Response) => {
  try {
  } catch (error: any) {
    return res.status(500).json({
      ok: false,
      message: "Error interno del servidor",
      error: error.message,
    });
  }
};
