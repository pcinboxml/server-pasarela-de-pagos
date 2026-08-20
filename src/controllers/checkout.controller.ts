import { Response } from "express";
import {
  calculateOrderQuote,
  calculateShippingEligibility,
  sanitizeDataPurchaseForProducts,
  validateDeliveryConfiguration,
} from "../services/paymentValidation";
import {
  validateCheckoutStockForItems,
  CheckoutStockValidationError,
  shouldBlockCheckoutOnStockError,
} from "../services/checkout-stock-validation.service";
import { TechSmartValidationError } from "../services/techsmart/techsmart.service";
import { DicotechValidationError } from "../services/dicotech/stock-validation.service";
import { parseBigInts } from "../services/utils";
import CustomRequestI from "../interface/customrequest.interface";
import {
  calculateGroupCosts,
  resolveProductsFromDatabase,
} from "../services/shippingCalculation.service";

/**
 * Cotización server-side: precios de productos, envío y seguro.
 * Con `partial: true` calcula solo grupos con método de envío seleccionado.
 */
export const getCalculateGroupQuote = async (
  req: CustomRequestI,
  res: Response,
) => {
  const { products, selection } = req.body;

  if (!Array.isArray(products) || products.length === 0) {
    return res.status(400).json({
      ok: false,
      message: "La lista de productos no puede estar vacía.",
    });
  }

  if (!selection || typeof selection !== "object") {
    return res.status(400).json({
      ok: false,
      message: "Faltan opciones de entrega para el grupo.",
    });
  }

  try {
    const resolved = await resolveProductsFromDatabase(
      products,
      Number(req.idUser),
    );

    if (!resolved.ok || !resolved.products) {
      return res.status(400).json({
        ok: false,
        message: resolved.message || "Productos inválidos",
      });
    }

    const costs = await calculateGroupCosts(
      resolved.products,
      {
        shipping_method: String(selection.shipping_method || ""),
        idAddress: selection.idAddress ?? null,
        wantsInsurance: selection.wantsInsurance ?? "no",
      },
      Number(req.idUser),
    );

    if ((costs as { error?: string }).error) {
      return res.status(400).json({
        ok: false,
        message: (costs as { error?: string }).error,
      });
    }

    return res.status(200).json({
      ok: true,
      message: "OK",
      data: parseBigInts(costs),
    });
  } catch (error: unknown) {
    const message =
      error instanceof Error
        ? error.message
        : "No se pudo calcular el envío del grupo.";
    return res.status(400).json({ ok: false, message });
  }
};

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
      message:
        "Faltan las opciones de entrega. Configura envío o sucursal para continuar.",
    });
  }

  try {
    const sanitizedPurchase = await sanitizeDataPurchaseForProducts(
      dataProduct,
      dataPurchase,
    );
    const quote = await calculateOrderQuote(
      Number(req.idUser),
      dataProduct,
      sanitizedPurchase,
      { partial: partial === true },
    );

    return res.status(200).json({
      ok: true,
      message: "OK",
      data: parseBigInts(quote),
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
    return res.status(200).json({ ok: true, message: "OK", data: parseBigInts(data) });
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
    const sanitizedPurchase = await sanitizeDataPurchaseForProducts(
      dataProduct,
      dataPurchase,
    );
    const result = await validateDeliveryConfiguration(
      dataProduct,
      sanitizedPurchase,
    );
    return res.status(200).json({ ok: true, message: "OK", data: parseBigInts(result) });
  } catch (error: unknown) {
    const message =
      error instanceof Error
        ? error.message
        : "No se pudo validar la configuración de entrega.";
    return res.status(400).json({ ok: false, message });
  }
};

export const validateCheckout = async (req: CustomRequestI, res: Response) => {
  const { dataProduct, dataPurchase, checkStock } = req.body;
  const shouldCheckStock = checkStock === true;

  if (!Array.isArray(dataProduct) || dataProduct.length === 0) {
    return res.status(400).json({
      ok: false,
      message: "La lista de productos no puede estar vacía.",
    });
  }

  if (!dataPurchase || typeof dataPurchase !== "object") {
    return res.status(400).json({
      ok: false,
      message:
        "Faltan las opciones de entrega. Configura envío o sucursal para continuar.",
    });
  }

  let quote: Awaited<ReturnType<typeof calculateOrderQuote>> | undefined;

  try {
    const sanitizedPurchase = await sanitizeDataPurchaseForProducts(
      dataProduct,
      dataPurchase,
    );

    const delivery = await validateDeliveryConfiguration(
      dataProduct,
      sanitizedPurchase,
    );

    if (!delivery.valid) {
      return res.status(400).json({
        ok: false,
        message: delivery.issues.map((issue) => issue.message).join(" "),
      });
    }

    quote = await calculateOrderQuote(
      Number(req.idUser),
      dataProduct,
      sanitizedPurchase,
    );

    if (shouldCheckStock) {
      await validateCheckoutStockForItems(
        dataProduct.map((item: any) => ({
          idProduct: Number(item.idProduct),
          idProductExt: item.idProductExt?.toString() ?? null,
          quantity: Number(item.quantity),
          storeId: item.storeId ?? null,
        })),
        { ...(req.headers.authorization ? { authHeader: req.headers.authorization } : {}) },
      );
    }

    return res.status(200).json({
      ok: true,
      message: shouldCheckStock ? "Checkout válido" : "Entrega y cotización válidas",
      data: parseBigInts({ quote, valid: true, stockChecked: shouldCheckStock }),
    });
  } catch (error: unknown) {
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
        "[checkout] Proveedor externo no disponible; validación parcial.",
        error instanceof Error ? error.message : error,
      );
      return res.status(200).json({
        ok: true,
        message:
          "El proveedor externo no respondió a tiempo. Puedes continuar, pero verifica el stock antes de pagar.",
        data: parseBigInts({
          quote,
          valid: true,
          stockChecked: false,
        }),
      });
    }

    const message =
      error instanceof Error ? error.message : "No se pudo validar el checkout.";

    return res.status(400).json({ ok: false, message });
  }
};
