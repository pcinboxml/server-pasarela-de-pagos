const DICOTECH_SERVICE_TO_API: Record<string, string> = {
  postDicotechService: "Zegucom HTTP",
  postDicotechGetProductBatched: "POST /services/get-product",
  validateDicotechStockForCheckoutItems: "POST /services/get-product",
  validateDicotechStockForOrderSales: "POST /services/get-product",
  buildDicotechPurchaseItems: "(local)",
  createDicotechPurchasesForOrder: "POST /services/create-purchase",
  syncDicotechCarrierTrackingBatch: "POST /services/set-tracking",
  fulfillDicotechOrderFromSales: "create-purchase → set-tracking",
  processDicotechOrderAfterPayment: "create-purchase → set-tracking",
  retryDicotechPostPayment: "admin retry create-purchase → set-tracking",
  syncTrackingForExistingDicotechPurchases: "POST /services/set-tracking (retry)",
};

function resolveApiLabel(fn: string): string {
  return DICOTECH_SERVICE_TO_API[fn] ?? "(Zegucom API)";
}

function sanitizeTrackingPayload(value: unknown): unknown {
  if (!value || typeof value !== "object") {
    return value;
  }

  if (Array.isArray(value)) {
    return value.map(sanitizeTrackingPayload);
  }

  const record = value as Record<string, unknown>;
  const out: Record<string, unknown> = {};

  for (const [key, val] of Object.entries(record)) {
    if (key === "base64_pdf" || key === "global_b64_pdf") {
      const str = String(val ?? "");
      out[key] =
        str === "0" || !str
          ? str
          : `[base64 ${str.length} chars]`;
      continue;
    }

    if (key === "password" || key === "user_key") {
      out[key] = key === "password" ? "***" : val;
      continue;
    }

    out[key] = sanitizeTrackingPayload(val);
  }

  return out;
}

export function sanitizeDicotechLogPayload(data: unknown): unknown {
  return sanitizeTrackingPayload(data);
}

export function logDicotechApi(
  phase: "request" | "response" | "error",
  operation: string,
  payload: unknown,
): void {
  const prefix = `[Dicotech API][${operation}][${phase}]`;
  const sanitized = sanitizeDicotechLogPayload(payload);

  if (phase === "error") {
    console.error(prefix, sanitized);
    return;
  }

  console.log(prefix, sanitized);
}

export function logDicotechService(
  fn: string,
  phase: "in" | "out" | "error",
  data: unknown,
): void {
  const api = resolveApiLabel(fn);
  const prefix = `[Dicotech service][${fn} → ${api}][${phase}]`;
  const sanitized = sanitizeDicotechLogPayload(data);

  if (phase === "error") {
    console.error(prefix, sanitized);
    return;
  }

  console.log(prefix, sanitized);
}
