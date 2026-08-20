import { Response } from "express";
import CustomRequestI from "../interface/customrequest.interface";
import { retryDicotechPostPayment } from "../services/retry-dicotech-post-payment.service";

export const adminRetryDicotechPostPayment = async (
  req: CustomRequestI,
  res: Response,
) => {
  try {
    const idOrder = Number(req.body?.idOrder);
    const adminUserId = Number(req.idUser);

    if (!idOrder || !adminUserId) {
      return res.status(400).json({
        ok: false,
        message: "Faltan idOrder o sesión de administrador",
      });
    }

    const result = await retryDicotechPostPayment(idOrder);

    if (!result.dicotech.ok) {
      return res.status(409).json({
        ok: false,
        message:
          ("error" in result.dicotech && result.dicotech.error) ||
          `Post-pago Dicotech incompleto para orden ${idOrder}`,
        data: result,
      });
    }

    return res.status(200).json({
      ok: true,
      message: `Post-pago Dicotech reintentado correctamente para orden ${idOrder}`,
      data: result,
    });
  } catch (error: unknown) {
    const message =
      error instanceof Error ? error.message : "Error al reintentar Dicotech";
    const statusCode =
      message.includes("no tiene productos Dicotech") ||
      message.includes("sin ventas") ||
      message.includes("no tiene líneas pagadas") ||
      message.includes("inválido")
        ? 409
        : 500;

    return res.status(statusCode).json({
      ok: false,
      message,
    });
  }
};
