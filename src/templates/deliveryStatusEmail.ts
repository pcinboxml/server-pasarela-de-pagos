import {
  formatMxn,
  resolveProductImageUrl,
  shippingMethodLabel,
} from "./purchaseConfirmationEmail";
import {
  EMAIL_BODY_BG,
  EMAIL_BORDER,
  EMAIL_BORDER_SOFT,
  EMAIL_BRAND_COLOR,
  EMAIL_CARD_BG,
  EMAIL_LOGO_URL,
  EMAIL_SURFACE,
  EMAIL_TEXT_BODY,
  EMAIL_TEXT_FOOTER,
  EMAIL_TEXT_MUTED,
  EMAIL_TEXT_PRIMARY,
  escapeHtml,
  resolveBoxIconUrl,
  resolveClientBaseUrl,
} from "./emailTheme";

export type DeliveryEmailStatus =
  | "procesando"
  | "disponible"
  | "enviado"
  | "entregado"
  | "cancelado";

export type DeliveryEmailProductRow = {
  name: string;
  quantity: number;
  imageUrl: string;
  /** Importe pagado por la línea (sales.total). */
  lineTotal?: number;
  /** Estatus de envío del producto. */
  shipStatusLabel?: string;
  /** Texto opcional bajo el nombre (guía, sucursal, etc.). */
  meta?: string;
};

export type DeliveryEmailShippingInfo = {
  carrier?: string;
  recipientName?: string;
  destinationLabel?: string;
  addressHtml?: string;
  trackingNumber?: string;
};

const TIMELINE_STEPS = [
  "Pedido",
  "Pagado",
  "Procesando",
  "En tránsito",
  "Entregado",
] as const;

const TIMELINE_INACTIVE = "#cccccc";
const TIMELINE_CONNECTOR_IDLE = "#e0e0e0";

export function deliveryStatusBannerTitle(status: DeliveryEmailStatus): string {
  switch (status) {
    case "procesando":
      return "Tu pedido está en proceso — PCInbox";
    case "disponible":
      return "Tu pedido está disponible — PCInbox";
    case "enviado":
      return "Tu pedido está en tránsito — PCInbox";
    case "entregado":
      return "Tu paquete ha sido entregado — PCInbox";
    case "cancelado":
      return "Tu pedido fue cancelado — PCInbox";
    default:
      return "Actualización de tu pedido — PCInbox";
  }
}

export function deliveryStatusHeadline(status: DeliveryEmailStatus): string {
  switch (status) {
    case "procesando":
      return "Tu pedido está en proceso de embarque";
    case "disponible":
      return "Tu pedido está disponible para recoger";
    case "enviado":
      return "Tu pedido se encuentra en tránsito";
    case "entregado":
      return "Tu paquete ha sido entregado";
    case "cancelado":
      return "Tu pedido fue cancelado";
    default:
      return "Actualización de tu pedido";
  }
}

export function deliveryStatusLabel(status: DeliveryEmailStatus): string {
  switch (status) {
    case "procesando":
      return "Procesando envío";
    case "disponible":
      return "Disponible";
    case "enviado":
      return "En tránsito";
    case "entregado":
      return "Pedido entregado";
    case "cancelado":
      return "Cancelado";
    default:
      return "Actualización";
  }
}

export function deliveryStatusSubject(
  status: DeliveryEmailStatus,
  orderId: number | string,
): string {
  const id = String(orderId);
  switch (status) {
    case "procesando":
      return `Tu pedido está en proceso de embarque — Pedido #${id} | PCInbox`;
    case "disponible":
      return `Tu pedido está disponible — Pedido #${id} | PCInbox`;
    case "enviado":
      return `Tu pedido está en tránsito — Pedido #${id} | PCInbox`;
    case "entregado":
      return `Tu paquete ha sido entregado — Pedido #${id} | PCInbox`;
    case "cancelado":
      return `Tu pedido fue cancelado — Pedido #${id} | PCInbox`;
    default:
      return `Actualización de tu pedido #${id} | PCInbox`;
  }
}

function getTimelineActiveStep(status: DeliveryEmailStatus): number {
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

function buildTimelineHtml(
  status: DeliveryEmailStatus,
  boxIconUrl: string,
): string {
  if (status === "cancelado") return "";

  const activeStep = getTimelineActiveStep(status);
  const stepLabels: string[] = TIMELINE_STEPS.map((label) => label);
  if (status === "disponible") {
    stepLabels[2] = "Disponible";
  }

  const circles = stepLabels
    .map((label, index) => {
      const stepNumber = index + 1;
      const isDone = stepNumber <= activeStep;
      const bg = isDone ? EMAIL_BRAND_COLOR : TIMELINE_INACTIVE;
      const connector =
        index < stepLabels.length - 1
          ? `<td style="width:18%;padding:0 2px;vertical-align:middle;">
              <div style="height:4px;border-radius:2px;background:${stepNumber < activeStep ? EMAIL_BRAND_COLOR : TIMELINE_CONNECTOR_IDLE};"></div>
            </td>`
          : "";

      return `<td align="center" style="width:14%;vertical-align:top;padding:0 2px;">
        <div style="width:34px;height:34px;border-radius:50%;background:${bg};margin:0 auto 8px auto;border:2px solid ${bg};text-align:center;line-height:30px;">
          <img src="${escapeHtml(boxIconUrl)}" alt="" width="18" height="18" style="display:inline-block;border:0;object-fit:contain;vertical-align:middle;" />
        </div>
        <div style="font-size:11px;line-height:14px;color:${isDone ? EMAIL_BRAND_COLOR : EMAIL_TEXT_FOOTER};font-weight:${isDone && stepNumber === activeStep ? "700" : "500"};">
          ${escapeHtml(label)}
        </div>
      </td>${connector}`;
    })
    .join("");

  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;background-color:${EMAIL_SURFACE};border:1px solid ${EMAIL_BORDER_SOFT};border-radius:12px;">
  <tr>
    <td style="padding:16px 18px;">
      <div style="font-size:12px;color:${EMAIL_TEXT_MUTED};margin-bottom:6px;">Estatus del pedido</div>
      <div style="font-size:16px;font-weight:bold;color:${EMAIL_BRAND_COLOR};margin-bottom:14px;">
        ${escapeHtml(deliveryStatusLabel(status))}
      </div>
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;">
        <tr>${circles}</tr>
      </table>
    </td>
  </tr>
</table>`;
}

function buildProductRowsHtml(products: DeliveryEmailProductRow[]): string {
  if (!products.length) {
    return `<tr><td colspan="4" style="padding:14px 8px;font-size:13px;color:${EMAIL_TEXT_MUTED};">Sin productos</td></tr>`;
  }

  return products
    .map((product) => {
      const img = escapeHtml(product.imageUrl || EMAIL_LOGO_URL);
      const name = escapeHtml(product.name || "Producto");
      const qty = Math.max(1, Number(product.quantity) || 1);
      const lineTotal =
        product.lineTotal != null && Number.isFinite(Number(product.lineTotal))
          ? formatMxn(Number(product.lineTotal))
          : "";
      const statusLine = product.shipStatusLabel
        ? `<div style="margin-top:4px;font-size:12px;color:${EMAIL_BRAND_COLOR};font-weight:bold;">${escapeHtml(product.shipStatusLabel)}</div>`
        : "";
      const meta = product.meta
        ? `<div style="margin-top:4px;font-size:12px;color:${EMAIL_TEXT_FOOTER};line-height:18px;">${escapeHtml(product.meta)}</div>`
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
  <td align="center" style="padding:12px 8px;border-bottom:1px solid #f0f0f0;font-size:13px;color:${EMAIL_TEXT_BODY};vertical-align:middle;">${qty}</td>
  <td align="right" style="padding:12px 8px;border-bottom:1px solid #f0f0f0;font-size:13px;color:${EMAIL_TEXT_PRIMARY};font-weight:bold;vertical-align:middle;">${lineTotal || "—"}</td>
</tr>`;
    })
    .join("\n");
}

function buildProductsSectionHtml(
  status: DeliveryEmailStatus,
  products: DeliveryEmailProductRow[],
): string {
  const titles: Record<DeliveryEmailStatus, string> = {
    procesando: "Productos en proceso de embarque",
    disponible: "Productos disponibles",
    enviado: "Productos en tránsito",
    entregado: "Contenido del pedido",
    cancelado: "Productos del pedido",
  };

  const productCount = products.reduce(
    (sum, product) => sum + Math.max(1, Number(product.quantity) || 1),
    0,
  );

  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;">
  <tr>
    <td colspan="4" style="padding:0 0 10px 0;font-size:15px;font-weight:bold;color:${EMAIL_TEXT_PRIMARY};">
      ${escapeHtml(titles[status])} (${productCount})
    </td>
  </tr>
  <tr style="background-color:${EMAIL_SURFACE};">
    <td style="padding:10px 8px;font-size:12px;font-weight:bold;color:#666666;border-bottom:1px solid ${EMAIL_BORDER};width:64px;">Img</td>
    <td style="padding:10px 8px;font-size:12px;font-weight:bold;color:#666666;border-bottom:1px solid ${EMAIL_BORDER};">Producto</td>
    <td align="center" style="padding:10px 8px;font-size:12px;font-weight:bold;color:#666666;border-bottom:1px solid ${EMAIL_BORDER};width:56px;">Cant.</td>
    <td align="right" style="padding:10px 8px;font-size:12px;font-weight:bold;color:#666666;border-bottom:1px solid ${EMAIL_BORDER};width:110px;">Importe</td>
  </tr>
  ${buildProductRowsHtml(products)}
</table>`;
}

function buildShippingInfoHtml(info?: DeliveryEmailShippingInfo): string {
  if (!info) return "";

  const rows: string[] = [];
  const pushRow = (label: string, value?: string) => {
    const text = String(value || "").trim();
    if (!text) return;
    rows.push(`<tr>
  <td style="padding:8px 0;font-size:13px;color:${EMAIL_TEXT_BODY};vertical-align:top;width:38%;">${escapeHtml(label)}</td>
  <td style="padding:8px 0;font-size:13px;color:#333333;line-height:20px;vertical-align:top;font-weight:bold;">${escapeHtml(text)}</td>
</tr>`);
  };

  pushRow("Enviado por", info.carrier);
  pushRow("Destinatario", info.recipientName);
  pushRow("Empresa destino", info.destinationLabel);
  if (info.trackingNumber) {
    pushRow("Número de guía", info.trackingNumber);
  }
  if (info.addressHtml) {
    rows.push(`<tr>
  <td style="padding:8px 0;font-size:13px;color:${EMAIL_TEXT_BODY};vertical-align:top;width:38%;">Dirección</td>
  <td style="padding:8px 0;font-size:13px;color:#333333;line-height:20px;vertical-align:top;">${info.addressHtml}</td>
</tr>`);
  }

  if (!rows.length) return "";

  return `<tr>
  <td style="padding:8px 24px 8px 24px;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;">
      <tr>
        <td colspan="2" style="padding:0 0 8px 0;font-size:15px;font-weight:bold;color:${EMAIL_TEXT_PRIMARY};">
          Datos de envío
        </td>
      </tr>
      ${rows.join("\n")}
    </table>
  </td>
</tr>`;
}

function resolveIntroText(
  status: DeliveryEmailStatus,
  introHtml?: string,
): string {
  if (introHtml) return introHtml;

  switch (status) {
    case "procesando":
      return "Los productos listados a continuación se están preparando para su envío. Te avisaremos cuando salgan de nuestro almacén.";
    case "enviado":
      return "Los productos listados a continuación ya fueron recolectados por la paquetería y se encuentran en camino.";
    case "entregado":
      return "Gracias por comprar en PCInbox. Esperamos que disfrutes tus productos.";
    case "disponible":
      return "Tu pedido ya está listo. Puedes pasar a recogerlo en la sucursal indicada.";
    case "cancelado":
      return "Lamentamos informarte que tu pedido fue cancelado. Si tienes dudas, contáctanos.";
    default:
      return "Te compartimos la actualización de tu pedido.";
  }
}

export function buildDeliveryStatusHtml(params: {
  customerName: string;
  orderId: number | string;
  status: DeliveryEmailStatus;
  introHtml?: string;
  products: DeliveryEmailProductRow[];
  shippingInfo?: DeliveryEmailShippingInfo;
  ctaHref?: string;
  ctaLabel?: string;
}): string {
  const status = params.status;
  const boxIconUrl = resolveBoxIconUrl();
  const clientBaseUrl = resolveClientBaseUrl();
  const headline = deliveryStatusHeadline(status);
  const bannerTitle = deliveryStatusBannerTitle(status);
  const timeline = buildTimelineHtml(status, boxIconUrl);
  const productsBlock = buildProductsSectionHtml(status, params.products);
  const shippingBlock = buildShippingInfoHtml(params.shippingInfo);
  const intro = resolveIntroText(status, params.introHtml);
  const safeName = escapeHtml(params.customerName || "cliente");
  const safeOrderId = escapeHtml(String(params.orderId));

  const ctaHref =
    params.ctaHref || `${clientBaseUrl}/historial-de-compras`;
  const ctaLabel = params.ctaLabel || "Ver mis compras";
  const year = String(new Date().getFullYear());

  return `<!DOCTYPE html>
<html lang="es">
  <body style="margin:0;padding:0;font-family:Arial,Helvetica,sans-serif;background-color:${EMAIL_BODY_BG};">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:${EMAIL_BODY_BG};padding:30px 0;">
      <tr>
        <td align="center">
          <table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:600px;background-color:${EMAIL_CARD_BG};border-collapse:collapse;border-radius:12px;overflow:hidden;">
            <tr>
              <td bgcolor="${EMAIL_BRAND_COLOR}" style="padding:20px;text-align:center;color:#ffffff;font-size:22px;font-weight:bold;">
                ${escapeHtml(bannerTitle)}
              </td>
            </tr>

            <tr>
              <td align="center" style="padding:30px 20px 10px 20px;">
                <img
                  alt="Logo PCInbox"
                  width="140"
                  height="140"
                  style="display:block;object-fit:contain;border:0;"
                  src="${EMAIL_LOGO_URL}"
                />
              </td>
            </tr>

            <tr>
              <td align="center" style="padding:10px 30px 8px 30px;font-size:16px;color:#333333;">
                <h2 style="margin:0 0 12px 0;color:${EMAIL_TEXT_PRIMARY};">${escapeHtml(headline)}</h2>
                <p style="margin:0 0 10px 0;line-height:24px;color:${EMAIL_TEXT_BODY};">
                  ¡Hola, <b>${safeName}</b>! ${escapeHtml(intro)}
                </p>
                <p style="margin:0;line-height:22px;color:${EMAIL_TEXT_MUTED};font-size:14px;">
                  Pedido <b>#${safeOrderId}</b>
                </p>
              </td>
            </tr>

            ${
              status !== "cancelado"
                ? `<tr><td style="padding:18px 24px 0 24px;">${timeline}</td></tr>`
                : ""
            }

            <tr>
              <td style="padding:18px 24px 8px 24px;">
                ${productsBlock}
              </td>
            </tr>

            ${shippingBlock}

            <tr>
              <td align="center" style="padding:0 30px 28px 30px;font-size:13px;line-height:20px;color:${EMAIL_TEXT_MUTED};">
                Si tienes dudas sobre tu pedido, responde este correo o contáctanos desde
                <a href="${escapeHtml(clientBaseUrl)}" style="color:${EMAIL_BRAND_COLOR};text-decoration:none;">pcinbox.com.mx</a>.
              </td>
            </tr>

            <tr>
              <td align="center" style="padding-bottom:30px;">
                <a
                  href="${escapeHtml(ctaHref)}"
                  style="background-color:${EMAIL_BRAND_COLOR};color:#ffffff;text-decoration:none;padding:14px 28px;border-radius:8px;display:inline-block;font-size:15px;font-weight:bold;"
                >
                  ${escapeHtml(ctaLabel)}
                </a>
              </td>
            </tr>

            <tr>
              <td align="center" style="padding:20px;font-size:12px;color:${EMAIL_TEXT_FOOTER};border-top:1px solid #eeeeee;">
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

function formatShipStatusLabel(raw: string | null | undefined): string {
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

export function mapSaleToEmailProduct(sale: {
  quantity?: number | null;
  total?: unknown;
  shipStatus?: string | null;
  products?: {
    name?: string | null;
    image_url?: unknown;
  } | null;
  meta?: string;
}): DeliveryEmailProductRow {
  const quantity = Math.max(1, Number(sale.quantity) || 1);
  const lineTotal = Number(sale.total);
  const shipStatusLabel = formatShipStatusLabel(sale.shipStatus);

  return {
    name: sale.products?.name || "Producto",
    quantity,
    imageUrl: resolveProductImageUrl(sale.products?.image_url),
    ...(Number.isFinite(lineTotal) ? { lineTotal } : {}),
    ...(shipStatusLabel ? { shipStatusLabel } : {}),
    ...(sale.meta ? { meta: sale.meta } : {}),
  };
}

export { shippingMethodLabel, formatMxn };
