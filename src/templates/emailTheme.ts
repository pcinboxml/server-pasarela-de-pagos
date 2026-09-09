/** Tokens compartidos — plantillas transaccionales PCInbox (Resend). */
export const EMAIL_BRAND_COLOR = "#bb3d4b";
export const EMAIL_LOGO_URL =
  "https://ik.imagekit.io/pcinboxkit/logos/logo.png?updatedAt=1759534318587";
export const EMAIL_BODY_BG = "#f4f4f4";
export const EMAIL_CARD_BG = "#ffffff";
export const EMAIL_TEXT_PRIMARY = "#222222";
export const EMAIL_TEXT_BODY = "#555555";
export const EMAIL_TEXT_MUTED = "#777777";
export const EMAIL_TEXT_FOOTER = "#888888";
export const EMAIL_BORDER = "#ececec";
export const EMAIL_BORDER_SOFT = "#e6e6e6";
export const EMAIL_SURFACE = "#f8f8f8";

export function resolveClientBaseUrl(): string {
  const base =
    process.env.BASE_URL_APP_CLIENT?.trim() ||
    process.env.NEXT_PUBLIC_BASE_URL?.trim() ||
    "https://www.pcinbox.com.mx";
  return base.replace(/\/$/, "");
}

export function resolveBoxIconUrl(): string {
  return `${resolveClientBaseUrl()}/caja_blanca_pcinbox.png`;
}

export function escapeHtml(value: string): string {
  return String(value || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export type EmailShippingVisual =
  | { kind: "image"; src: string; alt: string }
  | { kind: "car"; alt: string }
  | null;

/** Visual de paquetería para correos (logos públicos del client / ícono carro). */
export function resolveShippingMethodVisual(
  method?: string | null,
): EmailShippingVisual {
  const key = String(method || "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, "");

  if (key === "estafeta") {
    return {
      kind: "image",
      src: `${resolveClientBaseUrl()}/estafeta.png`,
      alt: "Estafeta",
    };
  }
  if (key === "paqueteexpress" || key === "paquete express") {
    return {
      kind: "image",
      src: `${resolveClientBaseUrl()}/paqueteexpress.png`,
      alt: "Paquete Express",
    };
  }
  if (key === "envioleon") {
    return { kind: "car", alt: "Envío personalizado" };
  }
  return null;
}

/** HTML compacto (logo o ícono carro) para filas de envío en plantillas. */
export function buildShippingMethodVisualHtml(
  method?: string | null,
): string {
  const visual = resolveShippingMethodVisual(method);
  if (!visual) return "";

  if (visual.kind === "image") {
    return `<img src="${escapeHtml(visual.src)}" alt="${escapeHtml(visual.alt)}" width="72" height="28" style="display:block;max-width:72px;max-height:28px;width:auto;height:28px;object-fit:contain;border:0;" />`;
  }

  // Ícono carro (envío personalizado) — emoji + círculo brand (compatible email).
  return `<span role="img" aria-label="${escapeHtml(visual.alt)}" style="display:inline-block;width:36px;height:36px;line-height:36px;text-align:center;border-radius:999px;background:#fce8ea;border:1px solid #f5c2c7;font-size:18px;">🚗</span>`;
}

/** Extrae últimos 4 dígitos de un número de tarjeta (enmascarado o completo). */
export function extractCardLast4(cardNumber?: string | null): string | null {
  const raw = String(cardNumber || "").trim();
  if (!raw) return null;
  const digits = raw.replace(/\D/g, "");
  if (digits.length >= 4) return digits.slice(-4);
  const match = raw.match(/(\d{4})\s*$/);
  return match?.[1] ?? null;
}
