import { Payment } from "mercadopago";
import { prisma } from "../db/prismaClient";
import ApiOpenPay from "../config/openpay";
import { sdkMp } from "../config/mercadopago";
import { handleMercadoPagoLinkPayment } from "./mercadopagoPosLink.service";
import { handleOpenPayLinkPagoWebhook } from "./openpayLinkPagoWebhook.service";
import { ensureRedisConnected } from "../infra/redis/redis.client";

const lastSync = new Map<string, number>();
/**
 * Mínimo entre consultas al proveedor por link. Las páginas consultan nuestro estado seguido (barato,
 * solo BD); al proveedor solo se le pregunta de vez en cuando, como respaldo de los webhooks.
 */
const MIN_INTERVAL_MS = 20000;

/**
 * Reserva el turno de consulta al proveedor para este link. Con Redis el límite vale para todas las
 * instancias del servidor; sin Redis, solo para este proceso.
 */
async function claimSyncSlot(referencia: string): Promise<boolean> {
  try {
    const redis = await ensureRedisConnected();
    if (redis) {
      const ok = await redis.set(
        `sync:${referencia}`,
        "1",
        "EX",
        Math.ceil(MIN_INTERVAL_MS / 1000),
        "NX",
      );
      return Boolean(ok);
    }
  } catch {
    /* sin Redis: límite en memoria */
  }
  const now = Date.now();
  if (now - (lastSync.get(referencia) || 0) < MIN_INTERVAL_MS) return false;
  lastSync.set(referencia, now);
  if (lastSync.size > 2000) lastSync.clear();
  return true;
}

/** Evento OpenPay equivalente al estado actual de un cargo (reusa el mismo manejador del webhook). */
function openPayEventType(status: string): string | null {
  switch (status) {
    case "completed":
      return "charge.succeeded";
    case "failed":
      return "charge.failed";
    case "cancelled":
      return "charge.cancelled";
    case "refunded":
      return "charge.refunded";
    case "charged_back":
      return "charge.charged_back";
    case "in_progress":
    case "charge_pending":
      return "charge.created";
    default:
      return null;
  }
}

/**
 * Consulta directamente al proveedor cómo va un link de pago y actualiza `link_pagos`
 * (y la venta POS si ya se pagó). No depende de webhooks: sirve al volver del pago,
 * al refrescar el POS o desde el historial. Sin `force`, limita a 1 consulta cada 20 s por link.
 */
export async function syncPosLink(
  referencia: string,
  opts: { force?: boolean; chargeId?: string } = {},
): Promise<void> {
  if (!opts.force && !(await claimSyncSlot(referencia))) return;

  const link = await prisma.link_pagos.findFirst({ where: { referencia } });
  if (!link) return;

  try {
    if (link.linkMP) {
      const res: any = await new Payment(sdkMp).search({
        options: {
          external_reference: referencia,
          sort: "date_created",
          criteria: "desc",
          limit: 10,
        },
      });
      const results: any[] = Array.isArray(res?.results) ? res.results : [];
      // Si alguno quedó aprobado manda; si no, el intento más reciente.
      const pick =
        results.find((p) => p?.status === "approved") || results[0];
      if (pick?.id) {
        await handleMercadoPagoLinkPayment(pick, String(pick.id));
      }
      return;
    }

    if (link.linkOP) {
      const base = `/${process.env.MERCHANT_ID_OPENPAY}/charges`;
      let charges: any[] = [];
      // Al volver del checkout OpenPay manda el id del cargo: consulta directa y exacta.
      if (opts.chargeId && /^[A-Za-z0-9_-]{6,64}$/.test(opts.chargeId)) {
        try {
          const one = await ApiOpenPay.get(`${base}/${opts.chargeId}`);
          if (one?.data && one.data.order_id === referencia) charges = [one.data];
        } catch {
          /* se cae al listado por order_id */
        }
      }
      if (!charges.length) {
        const resp = await ApiOpenPay.get(base, { params: { order_id: referencia } });
        charges = Array.isArray(resp?.data) ? resp.data : [];
      }
      const pick =
        charges.find((c) => c?.status === "completed") || charges[0];
      const type = pick ? openPayEventType(String(pick.status)) : null;
      if (pick && type) {
        await handleOpenPayLinkPagoWebhook(
          { type, transaction: pick },
          referencia,
        );
      }
    }
  } catch (error: any) {
    // Best-effort: si el proveedor no responde se conserva el estado actual.
    console.warn(
      "[pos-link-sync] no se pudo consultar al proveedor",
      referencia,
      error?.message,
    );
  }
}
