import { Response } from "express";
import CustomRequestI from "../interface/customrequest.interface";
import {
  executeOrderCancellation,
  executeAdminOrderCancellation,
} from "../services/order-cancellation.executor";
import {
  getOrderCancellationStatus,
  getAdminOrderCancellationStatus,
} from "../services/order-cancellation.service";
import { prisma } from "../db/prismaClient";

export const canCancelOrder = async (req: CustomRequestI, res: Response) => {
  try {
    const { idOrder } = req.body;

    if (!idOrder) {
      return res.status(400).json({
        ok: false,
        message: "Falta el idOrder en el body",
      });
    }

    const result = await getOrderCancellationStatus(
      Number(idOrder),
      Number(req.idUser),
    );

    if (!result) {
      return res.status(404).json({
        ok: false,
        message: `Orden ${idOrder} no encontrada`,
      });
    }

    return res.status(200).json({
      ok: true,
      message: "OK",
      data: result,
    });
  } catch (error: any) {
    return res.status(500).json({
      ok: false,
      message: "Error interno del servidor",
      error: error.message,
    });
  }
};

export const cancelOrder = async (req: CustomRequestI, res: Response) => {
  try {
    const { idOrder, cancelReason } = req.body;
    const userId = Number(req.idUser);

    if (!idOrder || !userId) {
      return res.status(400).json({
        ok: false,
        message: "Faltan idOrder o sesión de usuario",
      });
    }

    if (!cancelReason || !String(cancelReason).trim()) {
      return res.status(400).json({
        ok: false,
        message: "El motivo de cancelación es obligatorio",
      });
    }

    const result = await executeOrderCancellation({
      idOrder: Number(idOrder),
      userId,
      cancelReason: String(cancelReason).trim(),
    });

    return res.status(200).json({
      ok: true,
      message: "Compra cancelada correctamente",
      data: {
        data: result,
      },
    });
  } catch (error: any) {
    const statusCode =
      error.message?.includes("no encontrada") ||
      error.message?.includes("No es posible") ||
      error.message?.includes("obligatorio")
        ? error.message?.includes("obligatorio")
          ? 400
          : 409
        : 500;

    return res.status(statusCode).json({
      ok: false,
      message: error.message || "No se pudo cancelar la compra",
    });
  }
};

export const adminCanCancelOrder = async (
  req: CustomRequestI,
  res: Response,
) => {
  try {
    const { idOrder } = req.body;

    if (!idOrder) {
      return res.status(400).json({
        ok: false,
        message: "Falta el idOrder en el body",
      });
    }

    const result = await getAdminOrderCancellationStatus(Number(idOrder));

    if (!result) {
      return res.status(404).json({
        ok: false,
        message: `Orden ${idOrder} no encontrada`,
      });
    }

    return res.status(200).json({
      ok: true,
      message: "OK",
      data: result,
    });
  } catch (error: any) {
    return res.status(500).json({
      ok: false,
      message: "Error interno del servidor",
      error: error.message,
    });
  }
};

export const adminCancelOrder = async (req: CustomRequestI, res: Response) => {
  try {
    const { idOrder, cancelReason, manualOverride } = req.body;
    const adminUserId = Number(req.idUser);

    if (!idOrder || !adminUserId) {
      return res.status(400).json({
        ok: false,
        message: "Faltan idOrder o sesión de administrador",
      });
    }

    if (!cancelReason || !String(cancelReason).trim()) {
      return res.status(400).json({
        ok: false,
        message: "El motivo de cancelación es obligatorio",
      });
    }

    if (manualOverride === true) {
      const adminUser = await prisma.users.findFirst({
        where: { idUser: adminUserId },
        select: { role: true },
      });

      if (adminUser?.role !== "admin") {
        return res.status(403).json({
          ok: false,
          message: "Solo administradores pueden usar override manual",
        });
      }
    }

    const result = await executeAdminOrderCancellation({
      idOrder: Number(idOrder),
      adminUserId,
      cancelReason: String(cancelReason).trim(),
      manualOverride: manualOverride === true,
    });

    return res.status(200).json({
      ok: true,
      message: "Orden cancelada correctamente",
      data: { data: result },
    });
  } catch (error: any) {
    const statusCode =
      error.message?.includes("no encontrada") ||
      error.message?.includes("No es posible")
        ? 409
        : 500;

    return res.status(statusCode).json({
      ok: false,
      message: error.message || "No se pudo cancelar la orden",
    });
  }
};
