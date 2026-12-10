import { prisma } from "../db/prismaClient";
import { syncPosLink } from "../services/posLinkSync.service";

/**
 * Respaldo de los webhooks para links de pago POS: cada 30 s pregunta a OpenPay / Mercado Pago
 * por los links pendientes, para que el estado se actualice solo, sin que el cliente tenga que
 * volver a la página (botón "Finalizar") ni que haya un historial abierto.
 *
 *  - Links de hasta 20 min: en cada pasada (30 s).
 *  - Links de 20 a 90 min (pagos tardíos o con retraso del banco): cada 5 pasadas (~2.5 min).
 * El límite de 1 consulta cada 20 s por link (Redis o memoria) evita saturar a los proveedores.
 */
const TICK_MS = 30_000;
const FRESH_MS = 20 * 60 * 1000;
const MAX_AGE_MS = 90 * 60 * 1000;
const MAX_PER_TICK = 200;
const CONCURRENCY = 4;

let timer: NodeJS.Timeout | null = null;
let running = false;
let tick = 0;

export async function syncPendingPosLinks(): Promise<number> {
  if (running) return 0;
  running = true;
  try {
    tick++;
    const since = new Date(Date.now() - MAX_AGE_MS);
    const rows = await prisma.link_pagos.findMany({
      where: {
        status: "payment_pending",
        description: { startsWith: "Pago POS" },
        createdAt: { gte: since },
        OR: [{ linkMP: { not: null } }, { linkOP: { not: null } }],
      },
      select: { referencia: true, createdAt: true },
      orderBy: { createdAt: "desc" },
      take: MAX_PER_TICK,
    });
    const now = Date.now();
    const refs = rows
      .filter((r) => {
        if (!r.referencia) return false;
        const age = now - (r.createdAt ? new Date(r.createdAt).getTime() : 0);
        return age <= FRESH_MS || tick % 5 === 0;
      })
      .map((r) => String(r.referencia));
    let cursor = 0;
    const worker = async () => {
      while (cursor < refs.length) {
        const ref = refs[cursor++];
        if (ref) await syncPosLink(ref).catch(() => undefined);
      }
    };
    await Promise.all(Array.from({ length: Math.min(CONCURRENCY, refs.length) }, worker));
    return refs.length;
  } finally {
    running = false;
  }
}

export function startPosLinkStatusCron(): void {
  if (timer) return;
  const run = () =>
    void syncPendingPosLinks().catch((e) =>
      console.error("[cron][pos-link-status] falló la pasada", e?.message),
    );
  setTimeout(run, 20_000).unref?.();
  timer = setInterval(run, TICK_MS);
  timer.unref?.();
  console.log("[cron][pos-link-status] activo: consulta links POS pendientes cada 30 s");
}

export function stopPosLinkStatusCron(): void {
  if (timer) clearInterval(timer);
  timer = null;
}
