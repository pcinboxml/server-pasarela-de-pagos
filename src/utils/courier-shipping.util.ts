/** Métodos de envío por paquetería (guía de rastreo). */
const COURIER_SHIPPING_METHODS = new Set(["paqueteexpress", "estafeta"]);

export function normalizeShippingMethod(
  method?: string | null,
): string {
  return String(method || "").trim().toLowerCase();
}

export function isCourierShippingMethod(method?: string | null): boolean {
  return COURIER_SHIPPING_METHODS.has(normalizeShippingMethod(method));
}

export function resolveTrackingNumber(
  ...candidates: Array<string | null | undefined>
): string {
  for (const value of candidates) {
    const trimmed = String(value || "").trim();
    if (trimmed) return trimmed;
  }
  return "";
}
