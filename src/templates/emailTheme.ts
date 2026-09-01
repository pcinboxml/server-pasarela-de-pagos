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
