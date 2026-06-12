import { Response } from "express";
import { calculateOrderQuote } from "../services/paymentValidation";
import CustomRequestI from "../interface/customrequest.interface";

/**
 * Cotización server-side: precios de productos, envío y seguro.
 * Con `partial: true` calcula solo grupos con método de envío seleccionado.
 */
export const getCheckoutQuote = async (req: CustomRequestI, res: Response) => {
  const { dataProduct, dataPurchase, partial } = req.body;

  if (!Array.isArray(dataProduct) || dataProduct.length === 0) {
    return res.status(400).json({
      ok: false,
      message: "La lista de productos no puede estar vacía.",
    });
  }

  if (!dataPurchase || typeof dataPurchase !== "object") {
    return res.status(400).json({
      ok: false,
      message: "Faltan opciones de entrega (dataPurchase).",
    });
  }

  try {
    const quote = await calculateOrderQuote(
      Number(req.idUser),
      dataProduct,
      dataPurchase,
      { partial: partial === true },
    );

    return res.status(200).json({
      ok: true,
      message: "OK",
      data: quote,
    });
  } catch (error: any) {
    return res.status(400).json({
      ok: false,
      message: error?.message || "No se pudo calcular la cotización.",
    });
  }
};
