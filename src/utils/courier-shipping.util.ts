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

/**
 * URL pública de rastreo con la guía.
 * Estafeta: portal cs.estafeta.com (abre el resultado de la guía).
 * Paquete Express: página oficial de rastreo (el usuario puede pegar la guía
 * si el sitio no prellena el campo; la guía ya va en el cuerpo del correo).
 */
export function buildCourierTrackingUrl(
  method?: string | null,
  trackingNumber?: string | null,
): string | null {
  const guide = resolveTrackingNumber(trackingNumber);
  if (!guide || !isCourierShippingMethod(method)) return null;

  const key = normalizeShippingMethod(method);
  if (key === "estafeta") {
    return `https://cs.estafeta.com/es/Tracking/searchByGet?wayBill=${encodeURIComponent(guide)}&wayBillType=1`;
  }
  if (key === "paqueteexpress") {
    // Sitio oficial; algunos clientes aceptan el query; si no, el usuario ve la guía en el correo.
    return `https://www.paquetexpress.com.mx/rastreo?trackingNumber=${encodeURIComponent(guide)}`;
  }
  return null;
}
