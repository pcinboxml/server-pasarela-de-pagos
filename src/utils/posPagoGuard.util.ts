import { NextFunction, Request, Response } from "express";
import { HttpRateLimiter, resolveClientIp } from "./http-rate-limiter.util";

/**
 * Protección de las páginas públicas de links de pago POS (/views/pos-pago/:referencia).
 * La referencia es el único "secreto" de la URL: se evita que alguien la adivine o
 * recorra referencias ajenas (enumeración) con tres capas:
 *  1) límite de peticiones por IP (consulta de estatus y cobro, por separado),
 *  2) bloqueo temporal de la IP tras varias referencias inexistentes,
 *  3) respuesta idéntica para "no existe" y "no válida" (sin pistas).
 */
export const posPagoViewLimiter = new HttpRateLimiter(
  Number(process.env.RATE_LIMIT_POS_PAGO_MAX || 120),
  60_000,
  "pos-pago-view",
);
export const posPagoPayLimiter = new HttpRateLimiter(
  Number(process.env.RATE_LIMIT_POS_PAGO_PAY_MAX || 20),
  60_000,
  "pos-pago-pay",
);

const MISS_LIMIT = Number(process.env.POS_PAGO_MISS_LIMIT || 12);
const MISS_WINDOW_MS = 10 * 60_000;
const misses = new Map<string, { count: number; first: number }>();

/** Registra una referencia inexistente/inválida pedida por esta IP. */
export function registerPosPagoMiss(req: Request): void {
  const ip = resolveClientIp(req);
  const now = Date.now();
  const cur = misses.get(ip);
  if (!cur || now - cur.first > MISS_WINDOW_MS) {
    misses.set(ip, { count: 1, first: now });
  } else {
    cur.count += 1;
  }
  if (misses.size > 5000) {
    for (const [k, v] of misses) if (now - v.first > MISS_WINDOW_MS) misses.delete(k);
  }
}

/** Bloquea (429) a la IP que acumuló demasiadas referencias inexistentes. */
export function blockPosPagoScanners(
  req: Request,
  res: Response,
  next: NextFunction,
): void {
  const cur = misses.get(resolveClientIp(req));
  if (cur && Date.now() - cur.first <= MISS_WINDOW_MS && cur.count >= MISS_LIMIT) {
    res.setHeader("Retry-After", "600");
    res.status(429).json({ ok: false, message: "Demasiadas solicitudes." });
    return;
  }
  next();
}
