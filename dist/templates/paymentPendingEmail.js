"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.payMethodLabel = exports.formatMxn = exports.resolveProductImageUrl = void 0;
exports.paymentPendingEmailSubject = paymentPendingEmailSubject;
exports.buildPaymentPendingEmailHtml = buildPaymentPendingEmailHtml;
const purchaseConfirmationEmail_1 = require("./purchaseConfirmationEmail");
Object.defineProperty(exports, "formatMxn", { enumerable: true, get: function () { return purchaseConfirmationEmail_1.formatMxn; } });
Object.defineProperty(exports, "payMethodLabel", { enumerable: true, get: function () { return purchaseConfirmationEmail_1.payMethodLabel; } });
Object.defineProperty(exports, "resolveProductImageUrl", { enumerable: true, get: function () { return purchaseConfirmationEmail_1.resolveProductImageUrl; } });
const emailTheme_1 = require("./emailTheme");
const TIMELINE_STEPS = [
    "Orden",
    "Pagado",
    "Procesando",
    "En tránsito",
    "Entregado",
];
const TIMELINE_INACTIVE = "#d1d5db";
const TIMELINE_CONNECTOR_IDLE = "#e5e7eb";
const TIMELINE_LABEL_IDLE = "#9ca3af";
/** Timeline en paso 2: pago acreditado (paid/completed). */
function buildPendingPaymentTimelineHtml() {
    const activeStep = 2;
    const stepCount = TIMELINE_STEPS.length;
    const nodeWidthPct = 14;
    const connectorWidthPct = Math.max(1, Math.floor((100 - nodeWidthPct * stepCount) / Math.max(1, stepCount - 1)));
    const boxIconUrl = (0, emailTheme_1.escapeHtml)((0, emailTheme_1.resolveBoxIconUrl)());
    const progressRowCells = [];
    const labelRowCells = [];
    for (let index = 0; index < stepCount; index += 1) {
        const stepNumber = index + 1;
        const isActive = stepNumber === activeStep;
        const isReached = stepNumber <= activeStep;
        const nodeBg = isReached ? emailTheme_1.EMAIL_BRAND_COLOR : TIMELINE_INACTIVE;
        progressRowCells.push(`<td width="${nodeWidthPct}%" align="center" valign="middle" style="padding:0;">
  <table role="presentation" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;margin:0 auto;">
    <tr>
      <td align="center" valign="middle" width="32" height="32" bgcolor="${nodeBg}" style="width:32px;height:32px;background-color:${nodeBg};border:0;border-radius:16px;text-align:center;line-height:32px;">
        <img src="${boxIconUrl}" alt="" width="16" height="16" style="display:inline-block;border:0;outline:none;text-decoration:none;vertical-align:middle;" />
      </td>
    </tr>
  </table>
</td>`);
        const labelColor = isActive
            ? emailTheme_1.EMAIL_BRAND_COLOR
            : isReached
                ? "#374151"
                : TIMELINE_LABEL_IDLE;
        const labelWeight = isActive ? "700" : "600";
        labelRowCells.push(`<td width="${nodeWidthPct}%" align="center" valign="top" style="padding:10px 2px 0 2px;font-family:Arial,Helvetica,sans-serif;font-size:11px;line-height:14px;color:${labelColor};font-weight:${labelWeight};">
  ${(0, emailTheme_1.escapeHtml)(TIMELINE_STEPS[index] || "")}
</td>`);
        if (index < stepCount - 1) {
            const connectorColor = activeStep > stepNumber ? emailTheme_1.EMAIL_BRAND_COLOR : TIMELINE_CONNECTOR_IDLE;
            progressRowCells.push(`<td width="${connectorWidthPct}%" align="center" valign="middle" style="padding:0 2px;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;">
    <tr>
      <td style="border-top:2px solid ${connectorColor};font-size:0;line-height:0;height:0;mso-line-height-rule:exactly;">&nbsp;</td>
    </tr>
  </table>
</td>`);
            labelRowCells.push(`<td width="${connectorWidthPct}%" style="padding:0;font-size:0;line-height:0;">&nbsp;</td>`);
        }
    }
    return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;background-color:${emailTheme_1.EMAIL_SURFACE};border:1px solid ${emailTheme_1.EMAIL_BORDER_SOFT};border-radius:12px;">
  <tr>
    <td style="padding:20px 16px 18px 16px;">
      <div style="font-family:Arial,Helvetica,sans-serif;font-size:11px;letter-spacing:0.06em;text-transform:uppercase;color:${emailTheme_1.EMAIL_TEXT_MUTED};margin:0 0 6px 0;font-weight:700;">
        Estatus de la orden
      </div>
      <div style="font-family:Arial,Helvetica,sans-serif;font-size:18px;font-weight:bold;color:${emailTheme_1.EMAIL_TEXT_PRIMARY};margin:0 0 20px 0;">
        Pago recibido
      </div>
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;width:100%;">
        <tr>
          ${progressRowCells.join("\n")}
        </tr>
        <tr>
          ${labelRowCells.join("\n")}
        </tr>
      </table>
    </td>
  </tr>
</table>`;
}
function buildProductRowsHtml(products) {
    if (!products.length) {
        return `<tr><td colspan="4" style="padding:14px 8px;font-size:13px;color:${emailTheme_1.EMAIL_TEXT_MUTED};">Sin productos</td></tr>`;
    }
    return products
        .map((product) => {
        const img = (0, emailTheme_1.escapeHtml)(product.imageUrl || emailTheme_1.EMAIL_LOGO_URL);
        const name = (0, emailTheme_1.escapeHtml)(product.name || "Producto");
        const qty = Math.max(1, Number(product.quantity) || 1);
        const lineTotal = product.lineTotal != null && Number.isFinite(Number(product.lineTotal))
            ? (0, purchaseConfirmationEmail_1.formatMxn)(Number(product.lineTotal))
            : "";
        return `<tr>
  <td style="padding:12px 8px;border-bottom:1px solid #f0f0f0;vertical-align:middle;">
    <img src="${img}" alt="${name}" width="52" height="52" style="display:block;object-fit:contain;border-radius:6px;background:#fafafa;border:0;" />
  </td>
  <td style="padding:12px 8px;border-bottom:1px solid #f0f0f0;font-size:13px;color:#333333;vertical-align:middle;">
    <div style="font-weight:bold;line-height:18px;">${name}</div>
  </td>
  <td align="center" style="padding:12px 8px;border-bottom:1px solid #f0f0f0;font-size:13px;color:${emailTheme_1.EMAIL_TEXT_BODY};vertical-align:middle;">${qty}</td>
  <td align="right" style="padding:12px 8px;border-bottom:1px solid #f0f0f0;font-size:13px;color:${emailTheme_1.EMAIL_TEXT_PRIMARY};font-weight:bold;vertical-align:middle;">${lineTotal || "—"}</td>
</tr>`;
    })
        .join("\n");
}
function buildProductsSectionHtml(products) {
    const productCount = products.reduce((sum, product) => sum + Math.max(1, Number(product.quantity) || 1), 0);
    return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;border:1px solid ${emailTheme_1.EMAIL_BORDER_SOFT};border-radius:12px;overflow:hidden;">
  <tr>
    <td style="padding:14px 14px 16px 14px;background-color:${emailTheme_1.EMAIL_CARD_BG};">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;">
        <tr>
          <td colspan="4" style="padding:0 0 10px 0;font-size:15px;font-weight:bold;color:${emailTheme_1.EMAIL_TEXT_PRIMARY};">
            Productos de tu orden (${productCount})
          </td>
        </tr>
        <tr style="background-color:${emailTheme_1.EMAIL_SURFACE};">
          <td style="padding:10px 8px;font-size:12px;font-weight:bold;color:#666666;border-bottom:1px solid ${emailTheme_1.EMAIL_BORDER};width:64px;">Img</td>
          <td style="padding:10px 8px;font-size:12px;font-weight:bold;color:#666666;border-bottom:1px solid ${emailTheme_1.EMAIL_BORDER};">Producto</td>
          <td align="center" style="padding:10px 8px;font-size:12px;font-weight:bold;color:#666666;border-bottom:1px solid ${emailTheme_1.EMAIL_BORDER};width:56px;">Cant.</td>
          <td align="right" style="padding:10px 8px;font-size:12px;font-weight:bold;color:#666666;border-bottom:1px solid ${emailTheme_1.EMAIL_BORDER};width:110px;">Importe</td>
        </tr>
        ${buildProductRowsHtml(products)}
      </table>
    </td>
  </tr>
</table>`;
}
function paymentPendingEmailSubject(orderId) {
    return `Pago recibido — se reflejará en hasta 24 horas — Orden #${orderId} | PCInbox`;
}
function buildPaymentPendingEmailHtml(params) {
    const clientBaseUrl = (0, emailTheme_1.resolveClientBaseUrl)();
    const safeName = (0, emailTheme_1.escapeHtml)(params.customerName || "cliente");
    const safeOrderId = (0, emailTheme_1.escapeHtml)(String(params.orderId));
    const methodLabel = (0, emailTheme_1.escapeHtml)((0, purchaseConfirmationEmail_1.payMethodLabel)(params.payMethod));
    const timeline = buildPendingPaymentTimelineHtml();
    const productsHtml = buildProductsSectionHtml(Array.isArray(params.products) ? params.products : []);
    const totalLine = params.grandTotal != null && Number.isFinite(Number(params.grandTotal))
        ? `<p style="margin:12px 0 0 0;line-height:22px;color:${emailTheme_1.EMAIL_TEXT_MUTED};font-size:14px;">
          Total de la orden: <b style="color:${emailTheme_1.EMAIL_TEXT_PRIMARY};">${(0, emailTheme_1.escapeHtml)((0, purchaseConfirmationEmail_1.formatMxn)(Number(params.grandTotal)))}</b>
        </p>`
        : "";
    const ctaHref = params.ctaHref || `${clientBaseUrl}/historial-de-compras`;
    const ctaLabel = params.ctaLabel || "Ver mis compras";
    const year = String(new Date().getFullYear());
    return `<!DOCTYPE html>
<html lang="es">
  <body style="margin:0;padding:0;font-family:Arial,Helvetica,sans-serif;background-color:${emailTheme_1.EMAIL_BODY_BG};">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:${emailTheme_1.EMAIL_BODY_BG};padding:30px 0;">
      <tr>
        <td align="center">
          <table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:600px;background-color:${emailTheme_1.EMAIL_CARD_BG};border-collapse:collapse;border-radius:12px;overflow:hidden;">
            <tr>
              <td bgcolor="${emailTheme_1.EMAIL_BRAND_COLOR}" style="padding:20px;text-align:center;color:#ffffff;font-size:22px;font-weight:bold;">
                Pago recibido — PCInbox
              </td>
            </tr>

            <tr>
              <td align="center" style="padding:30px 20px 10px 20px;">
                <img
                  alt="Logo PCInbox"
                  width="140"
                  height="140"
                  style="display:block;object-fit:contain;border:0;"
                  src="${emailTheme_1.EMAIL_LOGO_URL}"
                />
              </td>
            </tr>

            <tr>
              <td align="center" style="padding:10px 30px 8px 30px;font-size:16px;color:#333333;">
                <h2 style="margin:0 0 12px 0;color:${emailTheme_1.EMAIL_TEXT_PRIMARY};">Recibimos tu pago</h2>
                <p style="margin:0 0 10px 0;line-height:24px;color:${emailTheme_1.EMAIL_TEXT_BODY};">
                  ¡Hola, <b>${safeName}</b>! Tu pago con <b>${methodLabel}</b> quedó registrado correctamente.
                </p>
                <p style="margin:0;line-height:22px;color:${emailTheme_1.EMAIL_TEXT_MUTED};font-size:14px;">
                  <b>Orden #${safeOrderId}</b>
                </p>
                ${totalLine}
              </td>
            </tr>

            <tr>
              <td style="padding:18px 24px 0 24px;">
                <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;background-color:#fff7ed;border:1px solid #fed7aa;border-radius:10px;">
                  <tr>
                    <td style="padding:14px 16px;font-size:14px;line-height:22px;color:#9a3412;">
                      <strong style="display:block;margin-bottom:6px;color:#7c2d12;">Importante</strong>
                      El pago se reflejará en un lapso de <strong>24 horas</strong>.
                      Se enviará un correo o mensaje a tu número de teléfono proporcionado.
                    </td>
                  </tr>
                </table>
              </td>
            </tr>

            <tr>
              <td style="padding:18px 24px 0 24px;">${timeline}</td>
            </tr>

            <tr>
              <td style="padding:18px 24px 8px 24px;">
                ${productsHtml}
              </td>
            </tr>

            <tr>
              <td align="center" style="padding:0 30px 28px 30px;font-size:13px;line-height:20px;color:${emailTheme_1.EMAIL_TEXT_MUTED};">
                Si tienes dudas sobre tu orden, responde este correo o contáctanos desde
                <a href="${(0, emailTheme_1.escapeHtml)(clientBaseUrl)}" style="color:${emailTheme_1.EMAIL_BRAND_COLOR};text-decoration:none;">pcinbox.com.mx</a>.
              </td>
            </tr>

            <tr>
              <td align="center" style="padding-bottom:30px;">
                <a
                  href="${(0, emailTheme_1.escapeHtml)(ctaHref)}"
                  style="background-color:${emailTheme_1.EMAIL_BRAND_COLOR};color:#ffffff;text-decoration:none;padding:14px 28px;border-radius:8px;display:inline-block;font-size:15px;font-weight:bold;"
                >
                  ${(0, emailTheme_1.escapeHtml)(ctaLabel)}
                </a>
              </td>
            </tr>

            <tr>
              <td align="center" style="padding:20px;font-size:12px;color:${emailTheme_1.EMAIL_TEXT_FOOTER};border-top:1px solid #eeeeee;">
                © ${year} PCinBOX Bajío. Todos los derechos reservados.
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;
}
//# sourceMappingURL=paymentPendingEmail.js.map