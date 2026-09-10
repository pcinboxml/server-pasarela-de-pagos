"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.EMAIL_SURFACE = exports.EMAIL_BORDER_SOFT = exports.EMAIL_BORDER = exports.EMAIL_TEXT_FOOTER = exports.EMAIL_TEXT_MUTED = exports.EMAIL_TEXT_BODY = exports.EMAIL_TEXT_PRIMARY = exports.EMAIL_CARD_BG = exports.EMAIL_BODY_BG = exports.EMAIL_LOGO_URL = exports.EMAIL_BRAND_COLOR = void 0;
exports.resolveClientBaseUrl = resolveClientBaseUrl;
exports.resolveBoxIconUrl = resolveBoxIconUrl;
exports.escapeHtml = escapeHtml;
exports.resolveShippingMethodVisual = resolveShippingMethodVisual;
exports.buildShippingMethodVisualHtml = buildShippingMethodVisualHtml;
exports.extractCardLast4 = extractCardLast4;
/** Tokens compartidos — plantillas transaccionales PCInbox (Resend). */
exports.EMAIL_BRAND_COLOR = "#bb3d4b";
exports.EMAIL_LOGO_URL = "https://ik.imagekit.io/pcinboxkit/logos/logo.png?updatedAt=1759534318587";
exports.EMAIL_BODY_BG = "#f4f4f4";
exports.EMAIL_CARD_BG = "#ffffff";
exports.EMAIL_TEXT_PRIMARY = "#222222";
exports.EMAIL_TEXT_BODY = "#555555";
exports.EMAIL_TEXT_MUTED = "#777777";
exports.EMAIL_TEXT_FOOTER = "#888888";
exports.EMAIL_BORDER = "#ececec";
exports.EMAIL_BORDER_SOFT = "#e6e6e6";
exports.EMAIL_SURFACE = "#f8f8f8";
function resolveClientBaseUrl() {
    const base = process.env.BASE_URL_APP_CLIENT?.trim() ||
        process.env.NEXT_PUBLIC_BASE_URL?.trim() ||
        "https://www.pcinbox.com.mx";
    return base.replace(/\/$/, "");
}
function resolveBoxIconUrl() {
    return `${resolveClientBaseUrl()}/caja_blanca_pcinbox.png`;
}
function escapeHtml(value) {
    return String(value || "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;");
}
/** Visual de paquetería para correos (logos públicos del client / ícono carro). */
function resolveShippingMethodVisual(method) {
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
function buildShippingMethodVisualHtml(method) {
    const visual = resolveShippingMethodVisual(method);
    if (!visual)
        return "";
    if (visual.kind === "image") {
        return `<img src="${escapeHtml(visual.src)}" alt="${escapeHtml(visual.alt)}" width="72" height="28" style="display:block;max-width:72px;max-height:28px;width:auto;height:28px;object-fit:contain;border:0;" />`;
    }
    // Ícono carro (envío personalizado) — emoji + círculo brand (compatible email).
    return `<span role="img" aria-label="${escapeHtml(visual.alt)}" style="display:inline-block;width:36px;height:36px;line-height:36px;text-align:center;border-radius:999px;background:#fce8ea;border:1px solid #f5c2c7;font-size:18px;">🚗</span>`;
}
/** Extrae últimos 4 dígitos de un número de tarjeta (enmascarado o completo). */
function extractCardLast4(cardNumber) {
    const raw = String(cardNumber || "").trim();
    if (!raw)
        return null;
    const digits = raw.replace(/\D/g, "");
    if (digits.length >= 4)
        return digits.slice(-4);
    const match = raw.match(/(\d{4})\s*$/);
    return match?.[1] ?? null;
}
//# sourceMappingURL=emailTheme.js.map