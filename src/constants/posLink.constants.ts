/** Vigencia de los links de pago del POS (Mercado Pago y OpenPay). */
export const POS_LINK_TTL_MINUTES = 15;

/** Vencimiento redondeado al minuto siguiente (OpenPay solo acepta precisión de minuto). */
export function computePosLinkExpiry(from: Date = new Date()): Date {
  const raw = from.getTime() + POS_LINK_TTL_MINUTES * 60 * 1000;
  return new Date(Math.ceil(raw / 60000) * 60000);
}

/** "yyyy-MM-dd HH:mm" en hora de México, formato de `expiration_date` de OpenPay. */
export function formatOpenPayExpiration(date: Date): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Mexico_City",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);
  const get = (t: string) => parts.find((p) => p.type === t)?.value || "00";
  return `${get("year")}-${get("month")}-${get("day")} ${get("hour")}:${get("minute")}`;
}
