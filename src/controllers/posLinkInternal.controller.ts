import { Request, Response } from "express";
import crypto from "crypto";
import { prisma } from "../db/prismaClient";
import { POS_PAGO_REF_PATTERN } from "../services/posPagoEstatus.service";
import { syncPosLink } from "../services/posLinkSync.service";

/**
 * Cancela un link de pago POS aún pendiente (p. ej. la venta se canceló en el POS).
 * Servidor-a-servidor (X-POS-Internal-Secret). Un link ya pagado no se toca.
 */
export const cancelPosLink = async (req: Request, res: Response) => {
  const secret = process.env.POS_INTERNAL_SECRET?.trim();
  const provided = String(req.headers["x-pos-internal-secret"] || "").trim();
  if (
    !secret ||
    provided.length !== secret.length ||
    !crypto.timingSafeEqual(Buffer.from(provided), Buffer.from(secret))
  ) {
    return res.status(403).json({ ok: false, message: "No autorizado" });
  }

  const referencia = String(req.body?.referencia || "");
  if (!POS_PAGO_REF_PATTERN.test(referencia)) {
    return res.status(400).json({ ok: false, message: "Referencia inválida" });
  }

  // replaced=true: el POS generó un link nuevo (quizá de otro proveedor); también se cierran los rechazados.
  const replaced = req.body?.replaced === true;
  const result = await prisma.link_pagos.updateMany({
    where: replaced
      ? { referencia, status: { in: ["payment_pending", "failed", "rejected"] } }
      : { referencia, status: "payment_pending" },
    data: {
      status: "cancelled",
      updatedAt: new Date(),
      ...(replaced ? { failureReason: "LINK_REPLACED" } : {}),
    },
  });
  return res.status(200).json({ ok: true, cancelled: result.count });
};

/** Consulta al proveedor el estado real del link (sin webhooks). Servidor-a-servidor. */
export const syncPosLinkInternal = async (req: Request, res: Response) => {
  const secret = process.env.POS_INTERNAL_SECRET?.trim();
  const provided = String(req.headers["x-pos-internal-secret"] || "").trim();
  if (
    !secret ||
    provided.length !== secret.length ||
    !crypto.timingSafeEqual(Buffer.from(provided), Buffer.from(secret))
  ) {
    return res.status(403).json({ ok: false, message: "No autorizado" });
  }
  const referencia = String(req.body?.referencia || "");
  if (!POS_PAGO_REF_PATTERN.test(referencia)) {
    return res.status(400).json({ ok: false, message: "Referencia inválida" });
  }
  await syncPosLink(referencia, { force: req.body?.force === true });
  return res.status(200).json({ ok: true });
};
