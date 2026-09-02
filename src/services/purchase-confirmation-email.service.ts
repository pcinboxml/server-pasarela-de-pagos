import { prisma } from "../db/prismaClient";
import {
  sendCustomerEmailWithResend,
  type CustomerEmailAttachment,
} from "../config/resend";
import {
  buildPurchaseConfirmationHtml,
  formatMxn,
  isPickupShippingMethod,
  PCINBOX_LEON_MAPS_URL,
  PICKUP_SHIPPING_LABEL,
  resolveProductImageUrl,
  shippingMethodLabel,
  type PurchaseEmailProductRow,
  type PurchaseEmailShippingRow,
} from "../templates/purchaseConfirmationEmail";
import { generateShippingGuidePdfBase64 } from "./techsmart/guide-pdf.service";
import {
  isCourierShippingMethod,
  resolveTrackingNumber,
} from "../utils/courier-shipping.util";

type AddressLike = {
  street?: string | null;
  noExt?: string | null;
  noInt?: string | null;
  cologne?: string | null;
  city?: string | null;
  state?: string | null;
  country?: string | null;
  postalCode?: string | null;
} | null;

function formatDeliveryAddress(address: AddressLike): string {
  if (!address) return "";

  const streetLine = [
    address.street?.trim(),
    address.noExt?.trim() ? `#${address.noExt.trim()}` : "",
    address.noInt?.trim() ? `Int. ${address.noInt.trim()}` : "",
  ]
    .filter(Boolean)
    .join(" ");

  const localityLine = [
    address.cologne?.trim(),
    address.city?.trim(),
    address.state?.trim(),
    address.postalCode?.trim() ? `C.P. ${address.postalCode.trim()}` : "",
  ]
    .filter(Boolean)
    .join(", ");

  const country = address.country?.trim() || "";

  return [streetLine, localityLine, country].filter(Boolean).join(" · ");
}

/**
 * Agrupa por método + dirección (mismo bloque de entrega en el correo).
 * Suma costos e incluye la dirección formateada y guía de paquetería.
 */
function aggregateShipmentsForEmail(
  shipments: Array<{
    addressId?: bigint | number | null;
    shipping_method?: string | null;
    shippingCost?: unknown;
    insuranceCost?: unknown;
    requireInsurance?: unknown;
    trackingNumber?: string | null;
    addresses?: AddressLike;
  }>,
): PurchaseEmailShippingRow[] {
  const byBlock = new Map<string, PurchaseEmailShippingRow>();

  for (const shipment of shipments) {
    const method = String(shipment.shipping_method || "").trim() || "none";
    const addressId =
      shipment.addressId == null ? "null" : String(shipment.addressId);
    const key = `${method}|${addressId}`;

    const shippingCost = Math.max(0, Number(shipment.shippingCost ?? 0) || 0);
    const rawInsurance = Number(shipment.insuranceCost ?? 0) || 0;
    const insuranceCost =
      Number(shipment.requireInsurance) === 1 || rawInsurance > 0
        ? Math.max(0, rawInsurance)
        : 0;
    const addressText = formatDeliveryAddress(shipment.addresses ?? null);
    const trackingNumber = isCourierShippingMethod(shipment.shipping_method)
      ? resolveTrackingNumber(shipment.trackingNumber)
      : "";

    const existing = byBlock.get(key);
    if (existing) {
      existing.shippingCost += shippingCost;
      existing.insuranceCost += insuranceCost;
      if (!existing.addressText && addressText) {
        existing.addressText = addressText;
      }
      if (!existing.trackingNumber && trackingNumber) {
        existing.trackingNumber = trackingNumber;
      }
      continue;
    }

    const isPickup = isPickupShippingMethod(shipment.shipping_method);
    byBlock.set(key, {
      label: shippingMethodLabel(shipment.shipping_method),
      shippingCost,
      insuranceCost,
      addressText,
      ...(trackingNumber ? { trackingNumber } : {}),
      ...(isPickup ? { mapsUrl: PCINBOX_LEON_MAPS_URL } : {}),
    });
  }

  return Array.from(byBlock.values());
}

/**
 * Envía al comprador el correo de confirmación de compra vía Resend.
 * Pensado para dispararse una sola vez al pasar la orden a `paid`
 * (webhooks Mercado Pago / OpenPay vía paymentWebhook.service).
 */
export async function sendPurchaseConfirmationEmail(
  orderId: number,
): Promise<void> {
  if (!Number.isFinite(orderId) || orderId <= 0) return;

  const order = await prisma.order.findFirst({
    where: { idOrder: orderId },
    include: {
      users: {
        select: {
          email: true,
          name: true,
          lastname: true,
        },
      },
      sales: {
        include: {
          products: {
            select: {
              name: true,
              price: true,
              image_url: true,
            },
          },
          shipments: {
            select: {
              shipping_method: true,
              trackingNumber: true,
            },
          },
        },
      },
      shipments: {
        include: {
          addresses: true,
        },
      },
    },
  });

  if (!order) {
    console.warn(
      `[purchase-email] Orden ${orderId} no encontrada; correo no enviado`,
    );
    return;
  }

  const email = String(order.users?.email || "").trim();
  if (!email) {
    console.warn(
      `[purchase-email] Orden ${orderId} sin email de usuario; correo no enviado`,
    );
    return;
  }

  const techsmartGuides = await prisma.techsmart_guides.findMany({
    where: { idOrder: BigInt(orderId) },
    select: {
      idSale: true,
      guiaPedido: true,
      internalGuideNumber: true,
    },
  });
  const guideBySaleId = new Map<number, (typeof techsmartGuides)[number]>();
  for (const guide of techsmartGuides) {
    guideBySaleId.set(Number(guide.idSale), guide);
  }

  const shipmentById = new Map(
    (order.shipments || []).map((shipment) => [
      Number(shipment.idShipment),
      shipment,
    ]),
  );

  const products: PurchaseEmailProductRow[] = (order.sales || []).map(
    (sale) => {
      const quantity = Math.max(1, Number(sale.quantity) || 1);
      const lineTotal = Number(sale.total ?? 0);
      const unitFromProduct = Number(sale.products?.price ?? 0);
      const unitPrice =
        lineTotal > 0 ? lineTotal / quantity : unitFromProduct;

      const linkedShipment =
        sale.shipments ||
        (sale.shipmentId != null
          ? shipmentById.get(Number(sale.shipmentId))
          : undefined);
      const method =
        linkedShipment?.shipping_method || sale.shipments?.shipping_method;
      const guide = guideBySaleId.get(Number(sale.idSale));
      const trackingNumber = isCourierShippingMethod(method)
        ? resolveTrackingNumber(
            guide?.guiaPedido,
            guide?.internalGuideNumber,
            linkedShipment?.trackingNumber,
          )
        : "";

      return {
        name: sale.products?.name || `Producto #${sale.productId}`,
        quantity,
        unitPrice,
        lineTotal: lineTotal > 0 ? lineTotal : unitPrice * quantity,
        imageUrl: resolveProductImageUrl(sale.products?.image_url),
        ...(trackingNumber ? { trackingNumber } : {}),
      };
    },
  );

  const shipments = aggregateShipmentsForEmail(order.shipments || []);

  // Completa guías de bloque con las de techsmart si el shipment aún no las tiene.
  for (const row of shipments) {
    if (row.trackingNumber) continue;
    const matchingProduct = products.find((product) => product.trackingNumber);
    if (matchingProduct?.trackingNumber) {
      row.trackingNumber = matchingProduct.trackingNumber;
    }
  }

  const productsSubtotal = products.reduce(
    (sum, item) => sum + item.lineTotal,
    0,
  );
  const shippingTotal = shipments.reduce(
    (sum, item) => sum + item.shippingCost + item.insuranceCost,
    0,
  );
  const grandTotal =
    Number(order.totalAmount) > 0
      ? Number(order.totalAmount)
      : productsSubtotal + shippingTotal;

  const customerName =
    [order.users?.name, order.users?.lastname].filter(Boolean).join(" ").trim() ||
    "cliente";

  const html = buildPurchaseConfirmationHtml({
    customerName,
    orderId: Number(order.idOrder),
    payMethod: String(order.pay_method || ""),
    products,
    shipments,
    productsSubtotal,
    shippingTotal,
    grandTotal,
  });

  const textLines = [
    `¡Hola, ${customerName}!`,
    `Gracias por tu compra en PCInbox. Orden #${order.idOrder}.`,
    "",
    `Productos (${products.reduce((n, p) => n + p.quantity, 0)}):`,
    ...products.map((p) => {
      const guide = p.trackingNumber ? ` · Guía ${p.trackingNumber}` : "";
      return `- ${p.name} x${p.quantity} — ${formatMxn(p.lineTotal)}${guide}`;
    }),
  ];

  if (shipments.length > 0) {
    textLines.push("", "Envío y extras:");
    for (const s of shipments) {
      if (s.shippingCost > 0) {
        textLines.push(`- ${s.label}: ${formatMxn(s.shippingCost)}`);
      } else if (
        s.label === PICKUP_SHIPPING_LABEL ||
        s.label === "Recoger en sucursal" ||
        s.label === "Entrega digital (licencia)"
      ) {
        textLines.push(`- ${s.label}`);
        if (s.mapsUrl) {
          textLines.push(`  Ubicación: ${s.mapsUrl}`);
        }
      }
      if (s.addressText) {
        textLines.push(`  Dirección: ${s.addressText}`);
      }
      if (s.trackingNumber) {
        textLines.push(`  Guía: ${s.trackingNumber}`);
      }
      if (s.insuranceCost > 0) {
        textLines.push(`- Seguro de envío: ${formatMxn(s.insuranceCost)}`);
      }
    }
  }

  textLines.push(
    "",
    `Subtotal: ${formatMxn(productsSubtotal)}`,
    shippingTotal > 0 ? `Envío/seguros: ${formatMxn(shippingTotal)}` : "",
    `Total pagado: ${formatMxn(grandTotal)}`,
  );

  const guideAttachments = new Map<string, CustomerEmailAttachment>();
  const uniqueGuides = new Set<string>();
  for (const product of products) {
    if (product.trackingNumber) uniqueGuides.add(product.trackingNumber);
  }
  for (const shipment of shipments) {
    if (shipment.trackingNumber) uniqueGuides.add(shipment.trackingNumber);
  }

  for (const trackingNumber of uniqueGuides) {
    const carrierRow = shipments.find(
      (item) => item.trackingNumber === trackingNumber,
    );
    try {
      const pdfBase64 = await generateShippingGuidePdfBase64({
        trackingNumber,
        orderId: Number(order.idOrder),
        carrier: carrierRow?.label || "Paquetería",
        recipientName: customerName,
      });
      guideAttachments.set(trackingNumber, {
        filename: `guia-${trackingNumber}.pdf`,
        contentBase64: pdfBase64,
        contentType: "application/pdf",
      });
    } catch (error) {
      console.warn(
        `[purchase-email] No se pudo generar PDF guía ${trackingNumber}:`,
        error instanceof Error ? error.message : error,
      );
    }
  }

  const result = await sendCustomerEmailWithResend({
    to: email,
    subject: `Gracias por tu compra — Orden #${order.idOrder} | PCInbox`,
    text: textLines.filter(Boolean).join("\n"),
    html,
    attachments: [...guideAttachments.values()],
  });

  console.log(
    `[purchase-email] Confirmación enviada a ${email} (orden ${orderId}, guias=${guideAttachments.size}, resendId=${result.id || "n/a"})`,
  );
}
