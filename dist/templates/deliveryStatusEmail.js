"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.formatMxn = exports.shippingMethodLabel = void 0;
exports.deliveryStatusBannerTitle = deliveryStatusBannerTitle;
exports.deliveryStatusHeadline = deliveryStatusHeadline;
exports.deliveryStatusLabel = deliveryStatusLabel;
exports.deliveryStatusSubject = deliveryStatusSubject;
exports.buildDeliveryStatusHtml = buildDeliveryStatusHtml;
exports.mapSaleToEmailProduct = mapSaleToEmailProduct;
const purchaseConfirmationEmail_1 = require("./purchaseConfirmationEmail");
Object.defineProperty(exports, "formatMxn", { enumerable: true, get: function () { return purchaseConfirmationEmail_1.formatMxn; } });
Object.defineProperty(exports, "shippingMethodLabel", { enumerable: true, get: function () { return purchaseConfirmationEmail_1.shippingMethodLabel; } });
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
function deliveryStatusBannerTitle(status) {
    switch (status) {
        case "procesando":
            return "Tu orden está en proceso — PCInbox";
        case "disponible":
            return "Tu orden está disponible — PCInbox";
        case "enviado":
            return "Tu orden está en tránsito — PCInbox";
        case "entregado":
            return "Tu paquete ha sido entregado — PCInbox";
        case "cancelado":
            return "Tu orden fue cancelada — PCInbox";
        default:
            return "Actualización de tu orden — PCInbox";
    }
}
function deliveryStatusHeadline(status) {
    switch (status) {
        case "procesando":
            return "Tu orden está en proceso de embarque";
        case "disponible":
            return "Tu orden está disponible para recoger";
        case "enviado":
            return "Tu orden se encuentra en tránsito";
        case "entregado":
            return "Tu paquete ha sido entregado";
        case "cancelado":
            return "Tu orden fue cancelada";
        default:
            return "Actualización de tu orden";
    }
}
function deliveryStatusLabel(status) {
    switch (status) {
        case "procesando":
            return "Procesando envío";
        case "disponible":
            return "Disponible";
        case "enviado":
            return "En tránsito";
        case "entregado":
            return "Orden entregada";
        case "cancelado":
            return "Cancelado";
        default:
            return "Actualización";
    }
}
function deliveryStatusSubject(status, orderId) {
    const id = String(orderId);
    switch (status) {
        case "procesando":
            return `Tu orden está en proceso de embarque — Orden #${id} | PCInbox`;
        case "disponible":
            return `Tu orden está disponible — Orden #${id} | PCInbox`;
        case "enviado":
            return `Tu orden está en tránsito — Orden #${id} | PCInbox`;
        case "entregado":
            return `Tu paquete ha sido entregado — Orden #${id} | PCInbox`;
        case "cancelado":
            return `Tu orden fue cancelada — Orden #${id} | PCInbox`;
        default:
            return `Actualización de tu orden #${id} | PCInbox`;
    }
}
function getTimelineActiveStep(status) {
    switch (status) {
        case "procesando":
        case "disponible":
            return 3;
        case "enviado":
            return 4;
        case "entregado":
            return 5;
        default:
            return 3;
    }
}
function buildTimelineHtml(status) {
    if (status === "cancelado")
        return "";
    const activeStep = getTimelineActiveStep(status);
    const stepLabels = TIMELINE_STEPS.map((label) => label);
    if (status === "disponible") {
        stepLabels[2] = "Disponible";
    }
    const stepCount = stepLabels.length;
    const nodeWidthPct = 14;
    const connectorWidthPct = Math.max(1, Math.floor((100 - nodeWidthPct * stepCount) / Math.max(1, stepCount - 1)));
    const progressRowCells = [];
    const labelRowCells = [];
    for (let index = 0; index < stepCount; index += 1) {
        const stepNumber = index + 1;
        const isDone = stepNumber < activeStep;
        const isActive = stepNumber === activeStep;
        const isReached = stepNumber <= activeStep;
        const nodeBg = isReached ? emailTheme_1.EMAIL_BRAND_COLOR : "#ffffff";
        const nodeBorder = isReached ? emailTheme_1.EMAIL_BRAND_COLOR : TIMELINE_INACTIVE;
        const nodeFg = isReached ? "#ffffff" : TIMELINE_LABEL_IDLE;
        const nodeText = isDone ? "&#10003;" : String(stepNumber);
        progressRowCells.push(`<td width="${nodeWidthPct}%" align="center" valign="middle" style="padding:0;">
  <table role="presentation" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;margin:0 auto;">
    <tr>
      <td align="center" valign="middle" width="28" height="28" bgcolor="${nodeBg}" style="width:28px;height:28px;background-color:${nodeBg};border:2px solid ${nodeBorder};border-radius:14px;color:${nodeFg};font-family:Arial,Helvetica,sans-serif;font-size:12px;font-weight:700;line-height:28px;text-align:center;">
        ${nodeText}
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
  ${(0, emailTheme_1.escapeHtml)(stepLabels[index] || "")}
</td>`);
        if (index < stepCount - 1) {
            const connectorColor = activeStep > stepNumber ? emailTheme_1.EMAIL_BRAND_COLOR : TIMELINE_CONNECTOR_IDLE;
            // border-top (no height+background): evita barras gordas en Outlook/Gmail.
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
        ${(0, emailTheme_1.escapeHtml)(deliveryStatusLabel(status))}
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
        const statusLine = product.shipStatusLabel
            ? `<div style="margin-top:4px;font-size:12px;color:${emailTheme_1.EMAIL_BRAND_COLOR};font-weight:bold;">${(0, emailTheme_1.escapeHtml)(product.shipStatusLabel)}</div>`
            : "";
        const meta = product.meta
            ? `<div style="margin-top:4px;font-size:12px;color:${emailTheme_1.EMAIL_TEXT_FOOTER};line-height:18px;">${(0, emailTheme_1.escapeHtml)(product.meta)}</div>`
            : "";
        return `<tr>
  <td style="padding:12px 8px;border-bottom:1px solid #f0f0f0;vertical-align:middle;">
    <img src="${img}" alt="${name}" width="52" height="52" style="display:block;object-fit:contain;border-radius:6px;background:#fafafa;border:0;" />
  </td>
  <td style="padding:12px 8px;border-bottom:1px solid #f0f0f0;font-size:13px;color:#333333;vertical-align:middle;">
    <div style="font-weight:bold;line-height:18px;">${name}</div>
    ${statusLine}
    ${meta}
  </td>
  <td align="center" style="padding:12px 8px;border-bottom:1px solid #f0f0f0;font-size:13px;color:${emailTheme_1.EMAIL_TEXT_BODY};vertical-align:middle;">${qty}</td>
  <td align="right" style="padding:12px 8px;border-bottom:1px solid #f0f0f0;font-size:13px;color:${emailTheme_1.EMAIL_TEXT_PRIMARY};font-weight:bold;vertical-align:middle;">${lineTotal || "—"}</td>
</tr>`;
    })
        .join("\n");
}
function buildProductsSectionHtml(status, products, sectionTitle) {
    const titles = {
        procesando: "Productos en proceso de embarque",
        disponible: "Productos disponibles",
        enviado: "Productos en tránsito",
        entregado: "Contenido de la orden",
        cancelado: "Productos de la orden",
    };
    const productCount = products.reduce((sum, product) => sum + Math.max(1, Number(product.quantity) || 1), 0);
    const heading = sectionTitle || `${titles[status]} (${productCount})`;
    return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;">
  <tr>
    <td colspan="4" style="padding:0 0 10px 0;font-size:15px;font-weight:bold;color:${emailTheme_1.EMAIL_TEXT_PRIMARY};">
      ${(0, emailTheme_1.escapeHtml)(heading)}
    </td>
  </tr>
  <tr style="background-color:${emailTheme_1.EMAIL_SURFACE};">
    <td style="padding:10px 8px;font-size:12px;font-weight:bold;color:#666666;border-bottom:1px solid ${emailTheme_1.EMAIL_BORDER};width:64px;">Img</td>
    <td style="padding:10px 8px;font-size:12px;font-weight:bold;color:#666666;border-bottom:1px solid ${emailTheme_1.EMAIL_BORDER};">Producto</td>
    <td align="center" style="padding:10px 8px;font-size:12px;font-weight:bold;color:#666666;border-bottom:1px solid ${emailTheme_1.EMAIL_BORDER};width:56px;">Cant.</td>
    <td align="right" style="padding:10px 8px;font-size:12px;font-weight:bold;color:#666666;border-bottom:1px solid ${emailTheme_1.EMAIL_BORDER};width:110px;">Importe</td>
  </tr>
  ${buildProductRowsHtml(products)}
</table>`;
}
function buildShippingInfoHtml(info) {
    if (!info)
        return "";
    const rows = [];
    const pushRow = (label, value) => {
        const text = String(value || "").trim();
        if (!text)
            return;
        rows.push(`<tr>
  <td style="padding:8px 0;font-size:13px;color:${emailTheme_1.EMAIL_TEXT_BODY};vertical-align:top;width:38%;">${(0, emailTheme_1.escapeHtml)(label)}</td>
  <td style="padding:8px 0;font-size:13px;color:#333333;line-height:20px;vertical-align:top;font-weight:bold;">${(0, emailTheme_1.escapeHtml)(text)}</td>
</tr>`);
    };
    pushRow("Método de envío", info.carrier);
    pushRow("Destinatario", info.recipientName);
    if (info.addressHtml) {
        rows.push(`<tr>
  <td style="padding:8px 0;font-size:13px;color:${emailTheme_1.EMAIL_TEXT_BODY};vertical-align:top;width:38%;">Dirección de entrega</td>
  <td style="padding:8px 0;font-size:13px;color:#333333;line-height:20px;vertical-align:top;">${info.addressHtml}</td>
</tr>`);
    }
    const shippingCost = Math.max(0, Number(info.shippingCost) || 0);
    const insuranceCost = Math.max(0, Number(info.insuranceCost) || 0);
    if (shippingCost > 0) {
        pushRow("Costo de envío", (0, purchaseConfirmationEmail_1.formatMxn)(shippingCost));
    }
    if (insuranceCost > 0) {
        pushRow("Seguro de envío", (0, purchaseConfirmationEmail_1.formatMxn)(insuranceCost));
    }
    const tracking = String(info.trackingNumber || "").trim();
    const trackingBanner = tracking
        ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;margin:0 0 12px 0;background-color:#fff7f8;border:1px solid #f0d4d8;border-radius:10px;">
  <tr>
    <td style="padding:12px 14px;">
      <div style="font-size:11px;letter-spacing:0.04em;text-transform:uppercase;color:${emailTheme_1.EMAIL_TEXT_MUTED};font-weight:700;margin-bottom:4px;">Número de guía</div>
      <div style="font-size:16px;font-weight:bold;color:${emailTheme_1.EMAIL_BRAND_COLOR};letter-spacing:0.02em;word-break:break-all;">${(0, emailTheme_1.escapeHtml)(tracking)}</div>
      <div style="margin-top:4px;font-size:12px;color:${emailTheme_1.EMAIL_TEXT_FOOTER};">Úsala para rastrear tu paquete. El PDF de la guía va adjunto cuando está disponible.</div>
    </td>
  </tr>
</table>`
        : "";
    if (!rows.length && !trackingBanner)
        return "";
    return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;margin-top:12px;">
  <tr>
    <td colspan="2" style="padding:0 0 8px 0;font-size:14px;font-weight:bold;color:${emailTheme_1.EMAIL_TEXT_PRIMARY};">
      Datos de este envío
    </td>
  </tr>
  ${trackingBanner ? `<tr><td colspan="2">${trackingBanner}</td></tr>` : ""}
  ${rows.join("\n")}
</table>`;
}
function buildShipmentBlockHtml(status, block, index, totalBlocks) {
    const productCount = block.products.reduce((sum, product) => sum + Math.max(1, Number(product.quantity) || 1), 0);
    const title = block.title ||
        (totalBlocks > 1 ? `Envío ${index + 1}` : "Envío");
    const sectionTitle = `${title} · ${productCount} producto${productCount === 1 ? "" : "s"}`;
    const productsHtml = buildProductsSectionHtml(status, block.products, sectionTitle);
    const shippingHtml = buildShippingInfoHtml(block.shippingInfo);
    return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;border:1px solid ${emailTheme_1.EMAIL_BORDER_SOFT};border-radius:12px;overflow:hidden;margin:0 0 14px 0;">
  <tr>
    <td style="padding:14px 14px 16px 14px;background-color:${emailTheme_1.EMAIL_CARD_BG};">
      ${productsHtml}
      ${shippingHtml}
    </td>
  </tr>
</table>`;
}
function resolveIntroText(status, introHtml) {
    if (introHtml)
        return introHtml;
    switch (status) {
        case "procesando":
            return "Los productos listados a continuación se están preparando para su envío. Te avisaremos cuando salgan de nuestro almacén.";
        case "enviado":
            return "Los productos listados a continuación ya fueron recolectados por la paquetería y se encuentran en camino.";
        case "entregado":
            return "Gracias por comprar en PCInbox. Esperamos que disfrutes tus productos.";
        case "disponible":
            return "Tu orden ya está lista. Puedes pasar a recogerla en la sucursal indicada.";
        case "cancelado":
            return "Lamentamos informarte que tu orden fue cancelada. Si tienes dudas, contáctanos.";
        default:
            return "Te compartimos la actualización de tu orden.";
    }
}
function buildDeliveryStatusHtml(params) {
    const status = params.status;
    const clientBaseUrl = (0, emailTheme_1.resolveClientBaseUrl)();
    const headline = deliveryStatusHeadline(status);
    const bannerTitle = deliveryStatusBannerTitle(status);
    const timeline = buildTimelineHtml(status);
    const intro = resolveIntroText(status, params.introHtml);
    const safeName = (0, emailTheme_1.escapeHtml)(params.customerName || "cliente");
    const safeOrderId = (0, emailTheme_1.escapeHtml)(String(params.orderId));
    const blocks = Array.isArray(params.shipmentBlocks) && params.shipmentBlocks.length
        ? params.shipmentBlocks
        : [
            {
                title: "Envío",
                products: Array.isArray(params.products) ? params.products : [],
                ...(params.shippingInfo
                    ? { shippingInfo: params.shippingInfo }
                    : {}),
            },
        ];
    const blocksHtml = blocks
        .map((block, index) => buildShipmentBlockHtml(status, block, index, blocks.length))
        .join("\n");
    const multiBlockNote = blocks.length > 1
        ? `<tr>
  <td style="padding:0 24px 10px 24px;font-size:13px;line-height:20px;color:${emailTheme_1.EMAIL_TEXT_MUTED};">
    Tu orden tiene <strong>${blocks.length} envíos</strong>. Cada bloque muestra solo los productos y datos de ese envío para evitar confusiones.
  </td>
</tr>`
        : "";
    const digitalNote = params.hasDigitalLicenses
        ? `<tr>
  <td style="padding:0 24px 12px 24px;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;background-color:#f8f5ff;border:1px solid #e9d5ff;border-radius:10px;">
      <tr>
        <td style="padding:12px 14px;font-size:13px;line-height:20px;color:#5b21b6;">
          <strong>Licencias digitales:</strong> si tu orden incluye Windows, Office o antivirus,
          las claves de activación llegan en un <strong>correo aparte</strong> cuando estén listas.
          Este mensaje solo aplica a productos físicos y envíos.
        </td>
      </tr>
    </table>
  </td>
</tr>`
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
                ${(0, emailTheme_1.escapeHtml)(bannerTitle)}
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
                <h2 style="margin:0 0 12px 0;color:${emailTheme_1.EMAIL_TEXT_PRIMARY};">${(0, emailTheme_1.escapeHtml)(headline)}</h2>
                <p style="margin:0 0 10px 0;line-height:24px;color:${emailTheme_1.EMAIL_TEXT_BODY};">
                  ¡Hola, <b>${safeName}</b>! ${(0, emailTheme_1.escapeHtml)(intro)}
                </p>
                <p style="margin:0;line-height:22px;color:${emailTheme_1.EMAIL_TEXT_MUTED};font-size:14px;">
                  <b>Orden #${safeOrderId}</b>
                </p>
              </td>
            </tr>

            ${status !== "cancelado"
        ? `<tr><td style="padding:18px 24px 0 24px;">${timeline}</td></tr>`
        : ""}

            ${multiBlockNote}

            <tr>
              <td style="padding:18px 24px 8px 24px;">
                ${blocksHtml}
              </td>
            </tr>

            ${digitalNote}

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
function formatShipStatusLabel(raw) {
    const value = String(raw || "").trim().toLowerCase();
    switch (value) {
        case "procesando":
            return "Procesando";
        case "disponible":
            return "Disponible";
        case "enviado":
            return "Enviado";
        case "entregado":
            return "Entregado";
        case "cancelado":
            return "Cancelado";
        default:
            return value ? value.charAt(0).toUpperCase() + value.slice(1) : "";
    }
}
function mapSaleToEmailProduct(sale) {
    const quantity = Math.max(1, Number(sale.quantity) || 1);
    const lineTotal = Number(sale.total);
    const shipStatusLabel = formatShipStatusLabel(sale.shipStatus);
    return {
        name: sale.products?.name || "Producto",
        quantity,
        imageUrl: (0, purchaseConfirmationEmail_1.resolveProductImageUrl)(sale.products?.image_url),
        ...(Number.isFinite(lineTotal) ? { lineTotal } : {}),
        ...(shipStatusLabel ? { shipStatusLabel } : {}),
        ...(sale.meta ? { meta: sale.meta } : {}),
    };
}
