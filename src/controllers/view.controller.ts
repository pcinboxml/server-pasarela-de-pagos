import { Request, Response } from "express";
import path from "path";
import fs from "fs";

export const successPayMP = async (req: Request, res: Response) => {
  const { idOrder, date, totalAmount } = req.query;

  try {
    const pathHtml = path.resolve(__dirname, "../../src/views/successMP.ejs");

    if (!fs.existsSync(pathHtml)) {
      throw new Error(`No se encontró la plantilla en: ${pathHtml}`);
    }

    return res.render(pathHtml, {
      orden: idOrder,
      date: date,
      methodPay: "Mercado Pago",
      totalAmount: totalAmount,
      linkApp: `https://pcinbox-client.vercel.app/pay-end?idOrder=${idOrder}&method_pay=mercadopago`,
    });
  } catch (error: any) {
    return res.status(500).json({
      ok: false,
      message: "Error interno de servidor",
      error: error.message,
    });
  }
};
