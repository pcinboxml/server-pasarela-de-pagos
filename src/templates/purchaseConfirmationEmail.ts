import { resolveClientBaseUrl, buildShippingMethodVisualHtml, escapeHtml as themeEscapeHtml } from "./emailTheme";

/**
 * Plantilla HTML — confirmación de compra PCInbox (Resend)
 *
 * Se renderiza en Node con `buildPurchaseConfirmationHtml` y se envía
 * con `resend.emails.send({ html })`. Así soporta 1…N productos sin el
 * límite de ~2000 chars por variable de Resend Templates.
 *
 * Placeholders (relleno en runtime):
 * {{{NAME}}} {{{ORDER_ID}}} {{{PRODUCTS_COUNT}}} {{{PRODUCTS_ROWS}}}
 * {{{SHIPPING_BLOCK}}} {{{SUBTOTAL}}} {{{SHIPPING_TOTAL_ROW}}}
 * {{{GRAND_TOTAL}}} {{{PAY_METHOD}}} {{{YEAR}}}
 * {{{CLIENT_BASE_URL}}} {{{HISTORIAL_URL}}}
 */
export const PURCHASE_CONFIRMATION_EMAIL_TEMPLATE = `<!DOCTYPE html>
<html lang="es">
  <body style="margin:0;padding:0;font-family:Arial,Helvetica,sans-serif;background-color:#f4f4f4;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#f4f4f4;padding:30px 0;">
      <tr>
        <td align="center">
          <table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:600px;background-color:#ffffff;border-collapse:collapse;border-radius:12px;overflow:hidden;">
            <tr>
              <td bgcolor="#bb3d4b" style="padding:20px;text-align:center;color:#ffffff;font-size:22px;font-weight:bold;">
                ¡Gracias por tu compra! — PCInbox
              </td>
            </tr>

            <tr>
              <td align="center" style="padding:30px 20px 10px 20px;">
                <img
                  alt="Logo PCInbox"
                  width="140"
                  height="140"
                  style="display:block;object-fit:contain;border:0;"
                  src="https://ik.imagekit.io/pcinboxkit/logos/logo.png?updatedAt=1759534318587"
                />
              </td>
            </tr>

            <tr>
              <td align="center" style="padding:10px 30px 8px 30px;font-size:16px;color:#333333;">
                <h2 style="margin:0 0 12px 0;color:#222222;">¡Hola, {{{NAME}}}!</h2>
                <p style="margin:0 0 10px 0;line-height:24px;color:#555555;">
                  Recibimos tu pago correctamente. Gracias por confiar en
                  <b>PCInbox</b>. Aquí tienes el resumen de tu
                  <b>Orden #{{{ORDER_ID}}}</b>.
                </p>
                <p style="margin:0;line-height:22px;color:#777777;font-size:14px;">
                  Método de pago: <b>{{{PAY_METHOD}}}</b>
                </p>
              </td>
            </tr>

            <tr>
              <td style="padding:18px 24px 8px 24px;">
                <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;">
                  <tr>
                    <td colspan="4" style="padding:0 0 10px 0;font-size:15px;font-weight:bold;color:#222222;">
                      Productos ({{{PRODUCTS_COUNT}}})
                    </td>
                  </tr>
                  <tr style="background-color:#f8f8f8;">
                    <td style="padding:10px 8px;font-size:12px;font-weight:bold;color:#666666;border-bottom:1px solid #ececec;width:64px;">Img</td>
                    <td style="padding:10px 8px;font-size:12px;font-weight:bold;color:#666666;border-bottom:1px solid #ececec;">Producto</td>
                    <td align="center" style="padding:10px 8px;font-size:12px;font-weight:bold;color:#666666;border-bottom:1px solid #ececec;width:56px;">Cant.</td>
                    <td align="right" style="padding:10px 8px;font-size:12px;font-weight:bold;color:#666666;border-bottom:1px solid #ececec;width:110px;">Importe</td>
                  </tr>
                  {{{PRODUCTS_ROWS}}}
                </table>
              </td>
            </tr>

            {{{SHIPPING_BLOCK}}}

            <tr>
              <td style="padding:8px 24px 24px 24px;">
                <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;background-color:#f8f8f8;border:1px solid #e6e6e6;border-radius:12px;">
                  <tr>
                    <td style="padding:14px 16px;font-size:14px;color:#555555;">Subtotal productos</td>
                    <td align="right" style="padding:14px 16px;font-size:14px;color:#333333;font-weight:bold;">{{{SUBTOTAL}}}</td>
                  </tr>
                  {{{SHIPPING_TOTAL_ROW}}}
                  <tr>
                    <td style="padding:14px 16px;font-size:16px;color:#222222;font-weight:bold;border-top:1px solid #e6e6e6;">Total pagado</td>
                    <td align="right" style="padding:14px 16px;font-size:18px;color:#bb3d4b;font-weight:bold;border-top:1px solid #e6e6e6;">{{{GRAND_TOTAL}}}</td>
                  </tr>
                </table>
              </td>
            </tr>

            <tr>
              <td align="center" style="padding:0 30px 28px 30px;font-size:13px;line-height:20px;color:#777777;">
                Si tienes dudas sobre tu orden, responde este correo o contáctanos desde
                <a href="{{{CLIENT_BASE_URL}}}" style="color:#bb3d4b;text-decoration:none;">pcinbox.com.mx</a>.
              </td>
            </tr>

            <tr>
              <td align="center" style="padding-bottom:30px;">
                <a
                  href="{{{HISTORIAL_URL}}}"
                  style="background-color:#bb3d4b;color:#ffffff;text-decoration:none;padding:14px 28px;border-radius:8px;display:inline-block;font-size:15px;font-weight:bold;"
                >
                  Ver mis compras
                </a>
              </td>
            </tr>

            <tr>
              <td align="center" style="padding:20px;font-size:12px;color:#888888;border-top:1px solid #eeeeee;">
                © {{{YEAR}}} PCinBOX Bajío. Todos los derechos reservados.
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;

export type PurchaseEmailProductRow = {
  name: string;
  quantity: number;
  unitPrice: number;
  lineTotal: number;
  imageUrl: string;
  /** Guía de paquetería (si aplica). */
  trackingNumber?: string;
};

export type PurchaseEmailShippingRow = {
  label: string;
  shippingCost: number;
  insuranceCost: number;
  /** Clave del método (paqueteexpress, estafeta, envioLeon, …). */
  shippingMethod?: string | null;
  /** Dirección de entrega del bloque (si aplica). */
  addressText?: string;
  /** Número de guía cuando el método es paquetería. */
  trackingNumber?: string;
  /** Google Maps de la sucursal (pickup). */
  mapsUrl?: string;
};

/** Sucursal de recogida PCInbox León (mismo link que pcinbox-client). */
export const PCINBOX_LEON_MAPS_URL =
  "https://www.google.com/maps/place/pcinbox/@21.1450741,-101.647675,17z/data=!3m2!4b1!5s0x842bbec23a6339d7:0x97fd35425c83c996!4m6!3m5!1s0x842bbf44ccdc84cd:0x38a155fcdc248313!8m2!3d21.1450741!4d-101.6451001!16s%2Fg%2F11mvmjh65f?entry=ttu&g_ep=EgoyMDI2MDgzMS4wIKXMDSoASAFQAw%3D%3D";

export const PICKUP_SHIPPING_LABEL = "Recoger en sucursal PCinBox-León";

export function isPickupShippingMethod(method?: string | null): boolean {
  const key = String(method || "").trim().toLowerCase();
  return key === "sucursal" || key === "sucursalext";
}

const FALLBACK_IMAGE =
  "https://ik.imagekit.io/pcinboxkit/logos/logo.png?updatedAt=1759534318587";

function escapeHtml(value: string): string {
  return themeEscapeHtml(value);
}

export function formatMxn(amount: number): string {
  const value = Number.isFinite(amount) ? amount : 0;
  return new Intl.NumberFormat("es-MX", {
    style: "currency",
    currency: "MXN",
  }).format(value);
}

export function resolveProductImageUrl(imageUrl: unknown): string {
  if (Array.isArray(imageUrl) && imageUrl.length > 0) {
    const first = imageUrl.find(
      (item) => typeof item === "string" && item.trim().length > 0,
    );
    if (typeof first === "string") return first;
  }
  if (typeof imageUrl === "string" && imageUrl.trim()) return imageUrl.trim();
  return FALLBACK_IMAGE;
}

export function shippingMethodLabel(method: string | null | undefined): string {
  switch (String(method || "").trim().toLowerCase()) {
    case "sucursal":
    case "sucursalext":
      return PICKUP_SHIPPING_LABEL;
    case "digital":
      return "Entrega digital (licencia)";
    case "envioleon":
      return "Envío personalizado (León)";
    case "paqueteexpress":
      return "Paquete Express";
    case "estafeta":
      return "Estafeta";
    default:
      return method ? `Envío (${method})` : "Envío";
  }
}

export function payMethodLabel(
  method: string | null | undefined,
  options?: { cardLast4?: string | null },
): string {
  const last4 = String(options?.cardLast4 || "")
    .replace(/\D/g, "")
    .slice(-4);
  const withCard =
    last4.length === 4 ? ` terminada en ${last4}` : "";

  switch (String(method || "").trim().toLowerCase()) {
    case "mercadopago":
      return `Mercado Pago${withCard}`;
    case "tarjeta_de_credito":
      return `Tarjeta de crédito${withCard}`;
    case "tarjeta_de_debito":
    case "debito":
      return `Tarjeta de débito${withCard}`;
    case "oxxo":
      return "Efectivo";
    case "efectivo_sucursal":
      return "Efectivo en sucursal";
    case "tarjeta_sucursal":
      return `Tarjeta en sucursal${withCard}`;
    case "transferencia_bancaria":
      return "Transferencia bancaria";
    case "esperando":
      return "Pendiente de pago";
    default: {
      const raw = String(method || "").trim();
      if (!raw) return "Pago en línea";
      // Fallback: convierte snake_case a texto legible
      return raw
        .replace(/_/g, " ")
        .replace(/\b\w/g, (c) => c.toUpperCase());
    }
  }
}

/** Una fila HTML por producto — funciona igual con 1 o 50 ítems. */
function buildProductRowsHtml(products: PurchaseEmailProductRow[]): string {
  if (!products.length) {
    return `<tr><td colspan="4" style="padding:14px 8px;font-size:13px;color:#777777;">Sin productos</td></tr>`;
  }

  return products
    .map((product) => {
      const img = escapeHtml(product.imageUrl || FALLBACK_IMAGE);
      const name = escapeHtml(product.name || "Producto");
      const qty = Math.max(1, Number(product.quantity) || 1);
      const unit = formatMxn(product.unitPrice);
      const line = formatMxn(product.lineTotal);
      const tracking = String(product.trackingNumber || "").trim();
      const trackingHtml = tracking
        ? `<div style="margin-top:4px;font-size:12px;color:#bb3d4b;font-weight:bold;line-height:18px;">Guía: ${escapeHtml(tracking)}</div>`
        : "";

      return `<tr>
  <td style="padding:12px 8px;border-bottom:1px solid #f0f0f0;vertical-align:middle;">
    <img src="${img}" alt="${name}" width="52" height="52" style="display:block;object-fit:contain;border-radius:6px;background:#fafafa;border:0;" />
  </td>
  <td style="padding:12px 8px;border-bottom:1px solid #f0f0f0;font-size:13px;color:#333333;vertical-align:middle;">
    <div style="font-weight:bold;line-height:18px;">${name}</div>
    <div style="margin-top:4px;font-size:12px;color:#888888;">${unit} c/u</div>
    ${trackingHtml}
  </td>
  <td align="center" style="padding:12px 8px;border-bottom:1px solid #f0f0f0;font-size:13px;color:#555555;vertical-align:middle;">${qty}</td>
  <td align="right" style="padding:12px 8px;border-bottom:1px solid #f0f0f0;font-size:13px;color:#222222;font-weight:bold;vertical-align:middle;">${line}</td>
</tr>`;
    })
    .join("\n");
}

/**
 * Bloque de envío/seguro: 1 fila por bloque de entrega (ya agregado aguas arriba).
 * Incluye dirección cuando existe.
 */
function buildShippingBlockHtml(
  shipments: PurchaseEmailShippingRow[],
): string {
  const FREE_LABELS = new Set([
    PICKUP_SHIPPING_LABEL,
    "Recoger en sucursal",
    "Entrega digital (licencia)",
  ]);
  const parts: string[] = [];

  for (const row of shipments) {
    const rawLabel = row.label || "Envío";
    const mapsUrl = String(row.mapsUrl || "").trim();
    const methodVisual = buildShippingMethodVisualHtml(row.shippingMethod);
    const label = mapsUrl
      ? `<a href="${escapeHtml(mapsUrl)}" style="color:#bb3d4b;text-decoration:none;font-weight:bold;" target="_blank" rel="noopener noreferrer">${escapeHtml(rawLabel)}</a>`
      : `<span style="color:#222222;font-weight:bold;">${escapeHtml(rawLabel)}</span>`;
    const labelWithVisual = methodVisual
      ? `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;"><tr><td style="padding:0 12px 0 0;vertical-align:middle;">${methodVisual}</td><td style="padding:0;vertical-align:middle;font-size:14px;">${label}</td></tr></table>`
      : `<div style="font-size:14px;">${label}</div>`;
    const shippingCost = Math.max(0, Number(row.shippingCost) || 0);
    const insuranceCost = Math.max(0, Number(row.insuranceCost) || 0);
    const addressText = String(row.addressText || "").trim();
    const tracking = String(row.trackingNumber || "").trim();
    const addressHtml = addressText
      ? `<div style="margin-top:8px;padding:10px 12px;border-radius:10px;background:#ffffff;border:1px solid #ececec;"><div style="font-size:11px;letter-spacing:0.05em;text-transform:uppercase;color:#bb3d4b;font-weight:700;margin-bottom:4px;">Dirección</div><div style="font-size:13px;color:#222222;line-height:1.45;font-weight:600;">${escapeHtml(addressText)}</div></div>`
      : "";
    const mapsHintHtml =
      mapsUrl && !addressText
        ? `<div style="margin-top:8px;"><a href="${escapeHtml(mapsUrl)}" style="display:inline-block;padding:8px 12px;border-radius:999px;background:#bb3d4b;color:#ffffff;text-decoration:none;font-size:12px;font-weight:700;" target="_blank" rel="noopener noreferrer">Ver ubicación en Maps</a></div>`
        : "";
    const trackingHtml = tracking
      ? `<div style="margin-top:8px;padding:10px 12px;border-radius:10px;background:#fff7f8;border:1px solid #f0c9ce;"><div style="font-size:11px;letter-spacing:0.05em;text-transform:uppercase;color:#bb3d4b;font-weight:700;margin-bottom:4px;">Número de guía</div><div style="font-size:14px;color:#222222;font-weight:bold;word-break:break-all;">${escapeHtml(tracking)}</div></div>`
      : "";

    const blockBody = `${labelWithVisual}${addressHtml}${mapsHintHtml}${trackingHtml}`;

    if (shippingCost > 0) {
      parts.push(`<tr>
  <td style="padding:12px 14px;border-bottom:1px solid #f0f0f0;vertical-align:top;">
    <div style="font-size:11px;letter-spacing:0.05em;text-transform:uppercase;color:#bb3d4b;font-weight:700;margin-bottom:6px;">Método de envío</div>
    ${blockBody}
  </td>
  <td align="right" style="padding:12px 14px;border-bottom:1px solid #f0f0f0;font-size:15px;color:#bb3d4b;font-weight:bold;vertical-align:top;white-space:nowrap;">${formatMxn(shippingCost)}</td>
</tr>`);
    } else if (FREE_LABELS.has(row.label)) {
      parts.push(`<tr>
  <td colspan="2" style="padding:12px 14px;border-bottom:1px solid #f0f0f0;vertical-align:top;">
    <div style="font-size:11px;letter-spacing:0.05em;text-transform:uppercase;color:#bb3d4b;font-weight:700;margin-bottom:6px;">Entrega</div>
    ${blockBody}
  </td>
</tr>`);
    } else if (addressHtml || trackingHtml || mapsHintHtml || methodVisual) {
      parts.push(`<tr>
  <td colspan="2" style="padding:12px 14px;border-bottom:1px solid #f0f0f0;vertical-align:top;">
    <div style="font-size:11px;letter-spacing:0.05em;text-transform:uppercase;color:#bb3d4b;font-weight:700;margin-bottom:6px;">Envío</div>
    ${blockBody}
  </td>
</tr>`);
    }

    if (insuranceCost > 0) {
      parts.push(`<tr>
  <td style="padding:12px 14px;border-bottom:1px solid #f0f0f0;font-size:13px;color:#222222;font-weight:600;">Seguro de envío${rawLabel ? ` (${escapeHtml(rawLabel)})` : ""}</td>
  <td align="right" style="padding:12px 14px;border-bottom:1px solid #f0f0f0;font-size:15px;color:#bb3d4b;font-weight:bold;">${formatMxn(insuranceCost)}</td>
</tr>`);
    }
  }

  if (!parts.length) return "";

  return `<tr>
  <td style="padding:8px 24px 8px 24px;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;border:1px solid #ececec;border-radius:14px;overflow:hidden;background:#ffffff;">
      <tr>
        <td colspan="2" style="padding:12px 14px;background:linear-gradient(135deg,#bb3d4b 0%,#992230 100%);font-size:13px;font-weight:bold;color:#ffffff;letter-spacing:0.02em;">
          Envío y extras
        </td>
      </tr>
      ${parts.join("\n")}
    </table>
  </td>
</tr>`;
}

/** Fila resumen en el bloque de totales (detalle queda en SHIPPING_BLOCK). */
function buildShippingTotalRow(shippingTotal: number): string {
  if (shippingTotal <= 0) return "";
  return `<tr>
  <td style="padding:10px 16px;font-size:14px;color:#555555;">Envío y seguros</td>
  <td align="right" style="padding:10px 16px;font-size:14px;color:#333333;font-weight:bold;">${formatMxn(shippingTotal)}</td>
</tr>`;
}

export function buildPurchaseConfirmationHtml(params: {
  customerName: string;
  orderId: number | string;
  payMethod: string;
  /** Últimos 4 dígitos si el pago fue con tarjeta. */
  cardLast4?: string | null;
  products: PurchaseEmailProductRow[];
  shipments: PurchaseEmailShippingRow[];
  productsSubtotal: number;
  shippingTotal: number;
  grandTotal: number;
}): string {
  const products = Array.isArray(params.products) ? params.products : [];
  const shipments = Array.isArray(params.shipments) ? params.shipments : [];
  const shippingTotal = Math.max(0, Number(params.shippingTotal) || 0);
  const productsCount = products.reduce(
    (sum, p) => sum + Math.max(1, Number(p.quantity) || 1),
    0,
  );

  return PURCHASE_CONFIRMATION_EMAIL_TEMPLATE.replace(
    /\{\{\{(\w+)\}\}\}/g,
    (_, key: string) => {
      switch (key) {
        case "NAME":
          return escapeHtml(params.customerName || "cliente");
        case "ORDER_ID":
          return escapeHtml(String(params.orderId));
        case "PAY_METHOD":
          return escapeHtml(
            payMethodLabel(params.payMethod, { cardLast4: params.cardLast4 ?? null }),
          );
        case "PRODUCTS_COUNT":
          return String(productsCount);
        case "PRODUCTS_ROWS":
          return buildProductRowsHtml(products);
        case "SHIPPING_BLOCK":
          return buildShippingBlockHtml(shipments);
        case "SUBTOTAL":
          return formatMxn(params.productsSubtotal);
        case "SHIPPING_TOTAL":
          return formatMxn(shippingTotal);
        case "SHIPPING_TOTAL_ROW":
          return buildShippingTotalRow(shippingTotal);
        case "GRAND_TOTAL":
          return formatMxn(params.grandTotal);
        case "YEAR":
          return String(new Date().getFullYear());
        case "CLIENT_BASE_URL":
          return escapeHtml(resolveClientBaseUrl());
        case "HISTORIAL_URL":
          return escapeHtml(`${resolveClientBaseUrl()}/historial-de-compras`);
        default:
          return "";
      }
    },
  );
}
