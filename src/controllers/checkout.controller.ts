import { Response } from "express";
import { calculateOrderQuote, calculateShippingEligibility, validateDeliveryConfiguration } from "../services/paymentValidation";
import { validateTechSmartStockForCheckoutItems } from "../services/techsmart/stock-validation.service";
import { TechSmartValidationError } from "../services/techsmart/techsmart.service";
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

export const getCheckoutEligibility = async (
  req: CustomRequestI,
  res: Response,
) => {
  const { dataProduct } = req.body;

  if (!Array.isArray(dataProduct) || dataProduct.length === 0) {
    return res.status(400).json({
      ok: false,
      message: "La lista de productos no puede estar vacía.",
    });
  }

  try {
    const data = await calculateShippingEligibility(dataProduct);
    return res.status(200).json({ ok: true, message: "OK", data });
  } catch (error: unknown) {
    const message =
      error instanceof Error
        ? error.message
        : "No se pudo calcular elegibilidad de envío.";
    return res.status(400).json({ ok: false, message });
  }
};

export const validateDelivery = async (req: CustomRequestI, res: Response) => {
  const { dataProduct, dataPurchase } = req.body;

  if (!Array.isArray(dataProduct) || dataProduct.length === 0) {
    return res.status(400).json({
      ok: false,
      message: "La lista de productos no puede estar vacía.",
    });
  }

  try {
    const result = await validateDeliveryConfiguration(
      dataProduct,
      dataPurchase,
    );
    return res.status(200).json({ ok: true, message: "OK", data: result });
  } catch (error: unknown) {
    const message =
      error instanceof Error
        ? error.message
        : "No se pudo validar la configuración de entrega.";
    return res.status(400).json({ ok: false, message });
  }
};

export const validateCheckout = async (req: CustomRequestI, res: Response) => {
  const { dataProduct, dataPurchase } = req.body;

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
    );

    await validateTechSmartStockForCheckoutItems(
      dataProduct.map((item: any) => ({
        idProduct: Number(item.idProduct),
        idProductExt: item.idProductExt?.toString() ?? null,
        quantity: Number(item.quantity),
        providerId: Number(item.providerId),
      })),
    );

    return res.status(200).json({
      ok: true,
      message: "Checkout válido",
      data: { quote, valid: true },
    });
  } catch (error: unknown) {
    if (error instanceof TechSmartValidationError) {
      return res.status(400).json({ ok: false, message: error.message });
    }

    const message =
      error instanceof Error ? error.message : "No se pudo validar el checkout.";

    return res.status(400).json({ ok: false, message });
  }
};
