/** Tokens compartidos — plantillas transaccionales PCInbox (Resend). */
export declare const EMAIL_BRAND_COLOR = "#bb3d4b";
export declare const EMAIL_LOGO_URL = "https://ik.imagekit.io/pcinboxkit/logos/logo.png?updatedAt=1759534318587";
export declare const EMAIL_BODY_BG = "#f4f4f4";
export declare const EMAIL_CARD_BG = "#ffffff";
export declare const EMAIL_TEXT_PRIMARY = "#222222";
export declare const EMAIL_TEXT_BODY = "#555555";
export declare const EMAIL_TEXT_MUTED = "#777777";
export declare const EMAIL_TEXT_FOOTER = "#888888";
export declare const EMAIL_BORDER = "#ececec";
export declare const EMAIL_BORDER_SOFT = "#e6e6e6";
export declare const EMAIL_SURFACE = "#f8f8f8";
export declare function resolveClientBaseUrl(): string;
export declare function resolveBoxIconUrl(): string;
export declare function escapeHtml(value: string): string;
export type EmailShippingVisual = {
    kind: "image";
    src: string;
    alt: string;
} | {
    kind: "car";
    alt: string;
} | null;
/** Visual de paquetería para correos (logos públicos del client / ícono carro). */
export declare function resolveShippingMethodVisual(method?: string | null): EmailShippingVisual;
/** HTML compacto (logo o ícono carro) para filas de envío en plantillas. */
export declare function buildShippingMethodVisualHtml(method?: string | null): string;
/** Extrae últimos 4 dígitos de un número de tarjeta (enmascarado o completo). */
export declare function extractCardLast4(cardNumber?: string | null): string | null;
//# sourceMappingURL=emailTheme.d.ts.map