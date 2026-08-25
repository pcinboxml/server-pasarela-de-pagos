/**
 * Plantilla HTML — cancelación de compra PCInbox (Resend)
 *
 * Se renderiza en Node con `buildCancellationEmailHtml` y se envía
 * con `resend.emails.send({ html })` (sin template.id de Resend).
 * Mismo diseño base que la confirmación de compra.
 *
 * Placeholders:
 * {{{NAME}}} {{{ORDER_ID}}} {{{PRODUCTS_COUNT}}} {{{PRODUCTS_ROWS}}}
 * {{{SUBTOTAL}}} {{{SHIPPING_TOTAL_ROW}}} {{{GRAND_TOTAL}}}
 * {{{PAY_METHOD}}} {{{REFUND_MESSAGE}}} {{{CANCEL_REASON_BLOCK}}} {{{YEAR}}}
 */
import {
  formatMxn,
  payMethodLabel,
  type PurchaseEmailProductRow,
} from "./purchaseConfirmationEmail";

export const CANCELLATION_EMAIL_TEMPLATE = `<!DOCTYPE html>
<html lang="es">
  <body style="margin:0;padding:0;font-family:Arial,Helvetica,sans-serif;background-color:#f4f4f4;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#f4f4f4;padding:30px 0;">
      <tr>
        <td align="center">
          <table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:600px;background-color:#ffffff;border-collapse:collapse;border-radius:12px;overflow:hidden;">
            <tr>
              <td bgcolor="#bb3d4b" style="padding:20px;text-align:center;color:#ffffff;font-size:22px;font-weight:bold;">
                Compra cancelada — PCInbox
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
                <h2 style="margin:0 0 12px 0;color:#222222;">Hola, {{{NAME}}}</h2>
                <p style="margin:0 0 10px 0;line-height:24px;color:#555555;">
                  Tu pedido <b>#{{{ORDER_ID}}}</b> fue cancelado correctamente.
                  A continuación el detalle de los productos y el monto correspondiente.
                </p>
                <p style="margin:0;line-height:22px;color:#777777;font-size:14px;">
                  Método de pago: <b>{{{PAY_METHOD}}}</b>
                </p>
              </td>
            </tr>

            {{{CANCEL_REASON_BLOCK}}}

            <tr>
              <td style="padding:18px 24px 8px 24px;">
                <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;">
                  <tr>
                    <td colspan="4" style="padding:0 0 10px 0;font-size:15px;font-weight:bold;color:#222222;">
                      Productos cancelados ({{{PRODUCTS_COUNT}}})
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

            <tr>
              <td style="padding:8px 24px 16px 24px;">
                <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;background-color:#f8f8f8;border:1px solid #e6e6e6;border-radius:12px;">
                  <tr>
                    <td style="padding:14px 16px;font-size:14px;color:#555555;">Subtotal productos</td>
                    <td align="right" style="padding:14px 16px;font-size:14px;color:#333333;font-weight:bold;">{{{SUBTOTAL}}}</td>
                  </tr>
                  {{{SHIPPING_TOTAL_ROW}}}
                  <tr>
                    <td style="padding:14px 16px;font-size:16px;color:#222222;font-weight:bold;border-top:1px solid #e6e6e6;">Total a reembolsar</td>
                    <td align="right" style="padding:14px 16px;font-size:18px;color:#bb3d4b;font-weight:bold;border-top:1px solid #e6e6e6;">{{{GRAND_TOTAL}}}</td>
                  </tr>
                </table>
              </td>
            </tr>

            <tr>
              <td style="padding:0 24px 20px 24px;">
                <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;background-color:#fff8f8;border:1px solid #f0d0d4;border-radius:12px;">
                  <tr>
                    <td style="padding:16px;font-size:14px;line-height:22px;color:#555555;">
                      <b style="color:#bb3d4b;">Información de reembolso</b><br />
                      {{{REFUND_MESSAGE}}}
                    </td>
                  </tr>
                </table>
              </td>
            </tr>

            <tr>
              <td align="center" style="padding:0 30px 28px 30px;font-size:13px;line-height:20px;color:#777777;">
                Si tienes dudas sobre tu cancelación o reembolso, responde este correo o contáctanos desde
                <a href="https://www.pcinbox.com.mx" style="color:#bb3d4b;text-decoration:none;">pcinbox.com.mx</a>.
              </td>
            </tr>

            <tr>
              <td align="center" style="padding-bottom:30px;">
                <a
                  href="https://www.pcinbox.com.mx/historial-de-compras"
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

const FALLBACK_IMAGE =
  "https://ik.imagekit.io/pcinboxkit/logos/logo.png?updatedAt=1759534318587";

function escapeHtml(value: string): string {
  return String(value || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function getCancelRefundMessage(paymentMethod?: string | null): string {
  const method = String(paymentMethod || "")
    .toLowerCase()
    .trim();

  if (
    method === "tarjeta_de_credito" ||
    method === "tarjeta_de_debito" ||
    method === "tarjeta_sucursal" ||
    method === "mercadopago" ||
    method === "debito"
  ) {
    return "Tu reembolso se reflejará en 5 a 10 días hábiles en el mismo método de pago.";
  }

  if (method === "transferencia_bancaria") {
    return "Comunícate con la sucursal PCInbox para coordinar el reembolso por transferencia.";
  }

  if (
    method === "oxxo" ||
    method === "efectivo" ||
    method === "efectivo_sucursal"
  ) {
    return "El pago se realizó en un establecimiento afiliado (farmacia, tienda u otro). Para tu reembolso, acude a la sucursal PCInbox con tu comprobante y número de orden; te apoyaremos en efectivo o por transferencia bancaria.";
  }

  return "Recibirás instrucciones de reembolso según el método de pago utilizado.";
}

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

      return `<tr>
  <td style="padding:12px 8px;border-bottom:1px solid #f0f0f0;vertical-align:middle;">
    <img src="${img}" alt="${name}" width="52" height="52" style="display:block;object-fit:contain;border-radius:6px;background:#fafafa;border:0;" />
  </td>
  <td style="padding:12px 8px;border-bottom:1px solid #f0f0f0;font-size:13px;color:#333333;vertical-align:middle;">
    <div style="font-weight:bold;line-height:18px;">${name}</div>
    <div style="margin-top:4px;font-size:12px;color:#888888;">${unit} c/u</div>
  </td>
  <td align="center" style="padding:12px 8px;border-bottom:1px solid #f0f0f0;font-size:13px;color:#555555;vertical-align:middle;">${qty}</td>
  <td align="right" style="padding:12px 8px;border-bottom:1px solid #f0f0f0;font-size:13px;color:#222222;font-weight:bold;vertical-align:middle;">${line}</td>
</tr>`;
    })
    .join("\n");
}

function buildShippingTotalRow(shippingTotal: number): string {
  if (shippingTotal <= 0) return "";
  return `<tr>
  <td style="padding:10px 16px;font-size:14px;color:#555555;">Envío y seguros</td>
  <td align="right" style="padding:10px 16px;font-size:14px;color:#333333;font-weight:bold;">${formatMxn(shippingTotal)}</td>
</tr>`;
}

function buildCancelReasonBlock(reason?: string | null): string {
  const text = String(reason || "").trim();
  if (!text) return "";

  return `<tr>
  <td style="padding:8px 24px 0 24px;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;background-color:#f8f8f8;border:1px solid #e6e6e6;border-radius:12px;">
      <tr>
        <td style="padding:14px 16px;font-size:14px;line-height:22px;color:#555555;">
          <b style="color:#222222;">Motivo de cancelación</b><br />
          ${escapeHtml(text)}
        </td>
      </tr>
    </table>
  </td>
</tr>`;
}

export function buildCancellationEmailHtml(params: {
  customerName: string;
  orderId: number | string;
  payMethod: string;
  products: PurchaseEmailProductRow[];
  productsSubtotal: number;
  shippingTotal: number;
  grandTotal: number;
  refundMessage: string;
  cancelReason?: string | null;
}): string {
  const products = Array.isArray(params.products) ? params.products : [];
  const shippingTotal = Math.max(0, Number(params.shippingTotal) || 0);
  const productsCount = products.reduce(
    (sum, p) => sum + Math.max(1, Number(p.quantity) || 1),
    0,
  );

  return CANCELLATION_EMAIL_TEMPLATE.replace(/\{\{\{(\w+)\}\}\}/g, (_, key: string) => {
    switch (key) {
      case "NAME":
        return escapeHtml(params.customerName || "cliente");
      case "ORDER_ID":
        return escapeHtml(String(params.orderId));
      case "PAY_METHOD":
        return escapeHtml(payMethodLabel(params.payMethod));
      case "PRODUCTS_COUNT":
        return String(productsCount);
      case "PRODUCTS_ROWS":
        return buildProductRowsHtml(products);
      case "SUBTOTAL":
        return formatMxn(params.productsSubtotal);
      case "SHIPPING_TOTAL_ROW":
        return buildShippingTotalRow(shippingTotal);
      case "GRAND_TOTAL":
        return formatMxn(params.grandTotal);
      case "REFUND_MESSAGE":
        return escapeHtml(params.refundMessage);
      case "CANCEL_REASON_BLOCK":
        return buildCancelReasonBlock(params.cancelReason);
      case "YEAR":
        return String(new Date().getFullYear());
      default:
        return "";
    }
  });
}
