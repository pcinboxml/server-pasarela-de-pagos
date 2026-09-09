"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.EMAIL_SURFACE = exports.EMAIL_BORDER_SOFT = exports.EMAIL_BORDER = exports.EMAIL_TEXT_FOOTER = exports.EMAIL_TEXT_MUTED = exports.EMAIL_TEXT_BODY = exports.EMAIL_TEXT_PRIMARY = exports.EMAIL_CARD_BG = exports.EMAIL_BODY_BG = exports.EMAIL_LOGO_URL = exports.EMAIL_BRAND_COLOR = void 0;
exports.resolveClientBaseUrl = resolveClientBaseUrl;
exports.resolveBoxIconUrl = resolveBoxIconUrl;
exports.escapeHtml = escapeHtml;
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
