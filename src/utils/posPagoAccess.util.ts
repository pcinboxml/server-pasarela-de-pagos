import crypto from "crypto";
import path from "path";
import { NextFunction, Request, Response } from "express";
import { prisma } from "../db/prismaClient";
import { ensureRedisConnected } from "../infra/redis/redis.client";
import { HttpRateLimiter } from "./http-rate-limiter.util";
import { POS_PAGO_REF_PATTERN } from "../services/posPagoEstatus.service";

/**
 * Código de verificación de los links de pago POS.
 *
 * El cajero le dicta/entrega al cliente un código de 6 dígitos distinto al link. Sin él, la página
 * del link (estatus, pago) no muestra nada ni permite pagar. El código se deriva con HMAC de la
 * referencia y el secreto interno compartido con pcinbox-server (no se guarda en BD): ambos
 * servidores lo calculan igual. Al verificarlo se entrega una cookie firmada, solo para ese link.
 */

const CODE_DIGITS = 6;
const MAX_FAILS = Number(process.env.POS_PAGO_CODE_MAX_FAILS || 5);
const LOCK_SECONDS = Number(process.env.POS_PAGO_CODE_LOCK_SECONDS || 900);
const COOKIE_TTL_SECONDS = 2 * 60 * 60;

function secret(): string {
  return String(process.env.POS_INTERNAL_SECRET || "").trim();
}

/** Código esperado de un link (nunca se registra en logs). */
export function posLinkCode(referencia: string): string {
  const mac = crypto
    .createHmac("sha256", secret())
    .update(`pos-link-code:${referencia}`)
    .digest();
  return String(mac.readUInt32BE(0) % 10 ** CODE_DIGITS).padStart(CODE_DIGITS, "0");
}

function safeEqual(a: string, b: string): boolean {
  const ba = Buffer.from(a);
  const bb = Buffer.from(b);
  return ba.length === bb.length && crypto.timingSafeEqual(ba, bb);
}

/* ---------------- Cookie de acceso (por link) ---------------- */

function cookieName(referencia: string): string {
  return `pp_${crypto.createHash("sha256").update(referencia).digest("hex").slice(0, 16)}`;
}

function sign(referencia: string, exp: number): string {
  return crypto
    .createHmac("sha256", secret())
    .update(`pos-link-access:${referencia}:${exp}`)
    .digest("hex");
}

function readCookie(req: Request, name: string): string {
  const raw = String(req.headers.cookie || "");
  for (const part of raw.split(";")) {
    const i = part.indexOf("=");
    if (i > 0 && part.slice(0, i).trim() === name) return part.slice(i + 1).trim();
  }
  return "";
}

export function hasPosPagoAccess(req: Request, referencia: string): boolean {
  if (!secret()) return false;
  const value = readCookie(req, cookieName(referencia));
  const [expRaw, sig] = value.split(".");
  const exp = Number(expRaw);
  if (!sig || !Number.isFinite(exp) || exp < Math.floor(Date.now() / 1000)) return false;
  return safeEqual(sig, sign(referencia, exp));
}

function grantPosPagoAccess(req: Request, res: Response, referencia: string): void {
  const exp = Math.floor(Date.now() / 1000) + COOKIE_TTL_SECONDS;
  const secure = req.secure || process.env.NODE_ENV === "production";
  res.append(
    "Set-Cookie",
    `${cookieName(referencia)}=${exp}.${sign(referencia, exp)}; Path=/api/v1/views/pos-pago/${referencia}; Max-Age=${COOKIE_TTL_SECONDS}; HttpOnly; SameSite=Lax${secure ? "; Secure" : ""}`,
  );
}

/* ---------------- Intentos fallidos por link ---------------- */

const memFails = new Map<string, { count: number; until: number }>();

async function failState(referencia: string): Promise<{ locked: boolean; left: number }> {
  try {
    const redis = await ensureRedisConnected();
    if (redis) {
      const count = Number((await redis.get(`pp:fail:${referencia}`)) || 0);
      return { locked: count >= MAX_FAILS, left: Math.max(0, MAX_FAILS - count) };
    }
  } catch {
    /* sin Redis: memoria */
  }
  const cur = memFails.get(referencia);
  if (!cur || cur.until < Date.now()) return { locked: false, left: MAX_FAILS };
  return { locked: cur.count >= MAX_FAILS, left: Math.max(0, MAX_FAILS - cur.count) };
}

async function registerFail(referencia: string): Promise<void> {
  try {
    const redis = await ensureRedisConnected();
    if (redis) {
      const key = `pp:fail:${referencia}`;
      const n = await redis.incr(key);
      if (n === 1 || n === MAX_FAILS) await redis.expire(key, LOCK_SECONDS);
      return;
    }
  } catch {
    /* sin Redis: memoria */
  }
  const now = Date.now();
  const cur = memFails.get(referencia);
  if (!cur || cur.until < now) {
    memFails.set(referencia, { count: 1, until: now + LOCK_SECONDS * 1000 });
  } else {
    cur.count += 1;
    if (cur.count >= MAX_FAILS) cur.until = now + LOCK_SECONDS * 1000;
  }
  if (memFails.size > 5000) {
    for (const [k, v] of memFails) if (v.until < now) memFails.delete(k);
  }
}

async function clearFails(referencia: string): Promise<void> {
  memFails.delete(referencia);
  try {
    const redis = await ensureRedisConnected();
    if (redis) await redis.del(`pp:fail:${referencia}`);
  } catch {
    /* noop */
  }
}

/** Límite por IP para intentos de código (además del límite por link). */
export const posPagoCodeLimiter = new HttpRateLimiter(
  Number(process.env.RATE_LIMIT_POS_PAGO_CODE_MAX || 10),
  60_000,
  "pos-pago-code",
);

/* ---------------- Middleware y verificación ---------------- */

function renderCodePage(req: Request, res: Response, referencia: string, status = 200) {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Robots-Tag", "noindex");
  return res.status(status).render(
    path.resolve(__dirname, "../../src/views/posPagoCodigo.ejs"),
    {
      referencia,
      storeUrl: String(process.env.BASE_URL_APP_CLIENT || "").trim(),
      supportWhatsapp: String(process.env.SUPPORT_WHATSAPP || process.env.RECEIPT_WHATSAPP || "5214775334127").replace(/\D/g, ""),
    },
  );
}

/**
 * Exige el código de verificación para ver o pagar un link POS.
 * Los links no-POS (links genéricos del admin) y /estado quedan fuera.
 * Una referencia inexistente se trata igual que una real: no revela si existe.
 */
export async function requirePosPagoAccess(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const referencia = String(req.params.referencia || "");
    if (!POS_PAGO_REF_PATTERN.test(referencia)) {
      res.status(404).json({ ok: false, message: "Not found" });
      return;
    }
    if (hasPosPagoAccess(req, referencia)) return next();

    const row = await prisma.link_pagos.findFirst({
      where: { referencia },
      select: { description: true },
    });
    // Link genérico (no POS): no usa código.
    if (row && !String(row.description || "").startsWith("Pago POS")) return next();

    if (req.method !== "GET") {
      res.status(401).json({
        ok: false,
        code: "CODE_REQUIRED",
        message: "Verifica tu código para continuar.",
      });
      return;
    }
    renderCodePage(req, res, referencia);
  } catch {
    res.status(500).json({ ok: false, message: "Error interno del servidor" });
  }
}

/** POST /pos-pago/:referencia/verificar { codigo } */
export async function verifyPosPagoCode(req: Request, res: Response): Promise<void> {
  res.setHeader("Cache-Control", "no-store");
  const referencia = String(req.params.referencia || "");
  if (!POS_PAGO_REF_PATTERN.test(referencia) || !secret()) {
    res.status(404).json({ ok: false, message: "Not found" });
    return;
  }

  const state = await failState(referencia);
  if (state.locked) {
    res.status(429).json({
      ok: false,
      locked: true,
      message:
        "Demasiados intentos con código incorrecto. Por seguridad, pide un nuevo link en sucursal o intenta de nuevo en unos minutos.",
    });
    return;
  }

  const given = String(req.body?.codigo ?? "").replace(/\D/g, "");
  if (given.length === CODE_DIGITS && safeEqual(given, posLinkCode(referencia))) {
    await clearFails(referencia);
    grantPosPagoAccess(req, res, referencia);
    res.status(200).json({ ok: true });
    return;
  }

  await registerFail(referencia);
  const after = await failState(referencia);
  res.status(after.locked ? 429 : 401).json({
    ok: false,
    locked: after.locked,
    left: after.left,
    message: after.locked
      ? "Demasiados intentos con código incorrecto. Por seguridad, pide un nuevo link en sucursal o intenta de nuevo en unos minutos."
      : `Código incorrecto. Te quedan ${after.left} ${after.left === 1 ? "intento" : "intentos"}.`,
  });
}
