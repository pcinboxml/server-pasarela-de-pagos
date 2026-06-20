import { Request } from "express";

export function resolveMercadoPagoPaymentIds(req: Request): string[] {
  const ids = new Set<string>();
  const body = req.body || {};

  if (body?.type === "payment" && body?.data?.id != null) {
    ids.add(String(body.data.id));
  }

  if (
    typeof body?.action === "string" &&
    body.action.startsWith("payment.") &&
    body?.data?.id != null
  ) {
    ids.add(String(body.data.id));
  }

  const topic = String(req.query?.topic || req.query?.type || "");
  const queryId = req.query?.id ?? req.query?.["data.id"];
  if (topic === "payment" && queryId != null) {
    ids.add(String(queryId));
  }

  return [...ids];
}

export function resolveMercadoPagoMerchantOrderId(
  req: Request,
): string | null {
  const body = req.body || {};
  const topic = String(req.query?.topic || req.query?.type || "");

  if (body?.type === "merchant_order" && body?.data?.id != null) {
    return String(body.data.id);
  }

  if (topic === "merchant_order") {
    const queryId = req.query?.id ?? req.query?.["data.id"];
    if (queryId != null) {
      return String(queryId);
    }
  }

  return null;
}
