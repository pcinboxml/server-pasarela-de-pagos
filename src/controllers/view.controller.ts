import { Request, Response } from "express";
import path from "path";
import fs from "fs";
import {
  getPosPagoView,
  POS_PAGO_REF_PATTERN,
} from "../services/posPagoEstatus.service";
import {
  createLinkPreference,
  hasEmbeddedCheckout,
  posPayPageUrl,
  posStatusUrl,
  processEmbeddedLinkPayment,
} from "../services/mercadopagoPosLink.service";
import { prisma } from "../db/prismaClient";
import { syncPosLink } from "../services/posLinkSync.service";
import { registerPosPagoMiss } from "../utils/posPagoGuard.util";

const GENERIC_ERROR = { ok: false, message: "Error interno del servidor" };

export const estatusPay = async (req: Request, res: Response) => {
  // const { idOrder, date, totalAmount } = req.query;

  try {
    const pathHtml = path.resolve(__dirname, "../../src/views/estatusPay.ejs");

    if (!fs.existsSync(pathHtml)) {
      throw new Error(`No se encontró la plantilla en: ${pathHtml}`);
    }

    return res.render(pathHtml);
  } catch (error: any) {
    return res.status(500).json({
      ok: false,
      message: "Error interno de servidor",
      error: error.message,
    });
  }
};

export const successMP = async (req: Request, res: Response) => {
  try {
    const pathHtml = path.resolve(__dirname, "../../src/views/successMP.ejs");

    if (!fs.existsSync(pathHtml)) {
      throw new Error(`No se encontró la plantilla en: ${pathHtml}`);
    }

    return res.render(pathHtml);
  } catch (error: any) {
    return res.status(500).json({
      ok: false,
      message: "Error interno del servidor",
      error: error.message,
    });
  }
};

export const failedMP = async (req: Request, res: Response) => {
  try {
    const pathHtml = path.resolve(__dirname, "../../src/views/failedMP.ejs");

    if (!fs.existsSync(pathHtml)) {
      throw new Error(`No se encontró la plantilla en: ${pathHtml}`);
    }

    return res.render(pathHtml);
  } catch (error: any) {
    return res.status(500).json({
      ok: false,
      message: "Error interno del servidor",
      error: error.message,
    });
  }
};

export const pendingMP = async (req: Request, res: Response) => {
  try {
    const pathHtml = path.resolve(__dirname, "../../src/views/pendingMP.ejs");

    if (!fs.existsSync(pathHtml)) {
      throw new Error(`No se encontró la plantilla en: ${pathHtml}`);
    }

    return res.render(pathHtml);
  } catch (error: any) {
    return res.status(500).json({
      ok: false,
      message: "Error interno del servidor",
      error: error.message,
    });
  }
};

/**
 * Estatus de pago de links POS (Mercado Pago / OpenPay), independiente de pcinbox-client.
 * El estado sale de la BD (link_pagos), nunca de los query params del retorno.
 */
export const posPagoEstatus = async (req: Request, res: Response) => {
  try {
    const referencia = String(req.params.referencia || "");
    let view = await getPosPagoView(referencia);
    // Al volver del proveedor (trae parámetros) se confirma directo con él, reintentando
    // unos segundos para no mostrar "pendiente" cuando el pago ya fue aprobado.
    const returning = Object.keys(req.query || {}).length > 0;
    const chargeId = String(req.query.id || req.query.transaction_id || "");
    if (view && view.state === "pending") {
      for (let i = 0; i < (returning ? 5 : 1); i++) {
        await syncPosLink(referencia, { force: true, chargeId });
        view = await getPosPagoView(referencia);
        if (!view || view.state !== "pending") break;
        if (returning && i < 4) await new Promise((r) => setTimeout(r, 1200));
      }
    }
    // Parámetros que agrega el proveedor al volver; solo orientan el copy mientras se confirma.
    const hint = String(
      req.query.status || req.query.collection_status || "",
    ).toLowerCase();
    if (!view) registerPosPagoMiss(req);
    const page = path.resolve(__dirname, "../../src/views/posPagoEstatus.ejs");
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("X-Robots-Tag", "noindex");
    return res.status(view ? 200 : 404).render(page, {
      view,
      hint: hint.slice(0, 20),
      returning,
      supportWhatsapp: String(process.env.SUPPORT_WHATSAPP || "").replace(/\D/g, ""),
      // Destino del comprobante de pago (WhatsApp de PCinBOX, formato internacional sin "+").
      receiptWhatsapp: String(
        process.env.RECEIPT_WHATSAPP || "5214775334127",
      ).replace(/\D/g, ""),
      supportEmail: String(process.env.SUPPORT_EMAIL || "").trim(),
      storeUrl: String(process.env.BASE_URL_APP_CLIENT || "").trim(),
    });
  } catch (error: any) {
    return res.status(500).json(GENERIC_ERROR);
  }
};

/** Estado en JSON para el auto-refresco de la página de estatus. */
export const posPagoEstado = async (req: Request, res: Response) => {
  try {
    const referencia = String(req.params.referencia || "");
    let view = await getPosPagoView(referencia);
    if (view && view.state === "pending") {
      await syncPosLink(referencia);
      view = await getPosPagoView(referencia);
    }
    res.setHeader("Cache-Control", "no-store");
    if (!view) {
      registerPosPagoMiss(req);
      return res.status(404).json({ ok: false, state: "notfound" });
    }
    return res.status(200).json({ ok: true, state: view.state });
  } catch (error: any) {
    return res.status(500).json(GENERIC_ERROR);
  }
};

/** Pago embebido (Payment Brick) del link MP: al aprobarse redirige al instante a la pantalla de éxito. */
export const posPagoPagar = async (req: Request, res: Response) => {
  try {
    const referencia = String(req.params.referencia || "");
    const statusUrl = posStatusUrl(referencia);
    const view = await getPosPagoView(referencia);
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("X-Robots-Tag", "noindex");

    // Sin link, ya pagado/vencido/etc.: la página de estatus explica qué pasó.
    // "failed" también entra: tras un rechazo el cliente puede elegir otro medio mientras no venza.
    if (!view || (view.state !== "pending" && view.state !== "failed") || view.monto == null) {
      if (!view) registerPosPagoMiss(req);
      return res.redirect(302, statusUrl);
    }
    // Links anteriores (Checkout Pro) o sin llave pública: se usa la URL guardada.
    if (!hasEmbeddedCheckout() || view.payUrl !== posPayPageUrl(referencia)) {
      return res.redirect(302, view.payUrl || statusUrl);
    }

    const row = await prisma.link_pagos.findFirst({ where: { referencia } });
    let preferenceId: string | null = null;
    try {
      // La preferencia solo habilita el pago con saldo de Mercado Pago (wallet).
      const pref = await createLinkPreference(
        row as any,
        view.items.map((i) => `${i.quantity} x ${i.name}`).join(", "),
      );
      preferenceId = pref.id ? String(pref.id) : null;
    } catch (error) {
      console.warn("[pos-pago] no se pudo crear preferencia wallet", error);
    }

    return res.render(
      path.resolve(__dirname, "../../src/views/posPagoPagar.ejs"),
      {
        view,
        publicKey: String(process.env.MP_PUBLIC_KEY || "").trim(),
        preferenceId,
        payerEmail: row?.email || "",
        statusUrl,
      },
    );
  } catch (error: any) {
    return res.status(500).json(GENERIC_ERROR);
  }
};

/** Cobro del Payment Brick. El monto sale de la BD, no del navegador. */
export const posPagoProcesar = async (req: Request, res: Response) => {
  try {
    const referencia = String(req.params.referencia || "");
    if (!POS_PAGO_REF_PATTERN.test(referencia)) {
      registerPosPagoMiss(req);
      return res.status(404).json({ ok: false, message: "Link no encontrado." });
    }
    const result = await processEmbeddedLinkPayment(
      referencia,
      req.body?.formData ?? req.body,
    );
    res.setHeader("Cache-Control", "no-store");
    return res.status(result.httpStatus).json({
      ok: result.ok,
      status: result.status,
      message: result.message,
      ...(result.threeDs ? { threeDs: result.threeDs } : {}),
      ...(result.debug ? { debug: result.debug } : {}),
    });
  } catch (error: any) {
    return res
      .status(500)
      .json({ ok: false, message: "No pudimos procesar el pago." });
  }
};
