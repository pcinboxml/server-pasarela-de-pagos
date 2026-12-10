import { Request, Response } from "express";
import { safeEqual } from "../utils/safeEqual.util";
import {
  notifyOperationalAlert,
  OperationalAlertParams,
} from "../utils/operational-alert.util";

function isAuthorized(req: Request): boolean {
  const configuredKey = process.env.OPERATIONAL_ALERT_INTERNAL_KEY?.trim();
  if (!configuredKey) {
    return false;
  }

  const headerKey = String(req.headers["x-operational-alert-key"] || "");
  return safeEqual(headerKey, configuredKey);
}

export async function postOperationalAlert(
  req: Request,
  res: Response,
): Promise<Response> {
  if (!isAuthorized(req)) {
    return res.status(401).json({
      ok: false,
      message: "No autorizado",
    });
  }

  const body = req.body as Partial<OperationalAlertParams>;
  if (!body.level || !body.context || !body.message) {
    return res.status(400).json({
      ok: false,
      message: "Faltan level, context o message",
    });
  }

  await notifyOperationalAlert({
    level: body.level,
    context: body.context,
    message: body.message,
    ...(body.details !== undefined ? { details: body.details } : {}),
    ...(body.dedupeKey ? { dedupeKey: body.dedupeKey } : {}),
  });

  return res.status(200).json({ ok: true });
}
