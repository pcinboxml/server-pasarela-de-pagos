import { prisma } from "../db/prismaClient";
import { sendCustomerEmailWithResend } from "../config/resend";
import {
  formatMxn,
  resolveProductImageUrl,
  type PurchaseEmailProductRow,
} from "../templates/purchaseConfirmationEmail";
import {
  buildCancellationEmailHtml,
  getCancelRefundMessage,
} from "../templates/cancellationEmail";

/**
 * Envía al comprador el correo de cancelación/reembolso vía Resend (HTML inline).
 * No usa template.id de Resend Dashboard.
 * Fallos de correo se registran pero no deben revertir la cancelación.
 */
export async function sendCancellationEmail(params: {
  orderId: number;
  cancelReason?: string | null;
  refunded?: boolean;
}): Promise<void> {
  const orderId = Number(params.orderId);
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
        },
      },
      shipments: {
        select: {
          shippingCost: true,
          insuranceCost: true,
          requireInsurance: true,
        },
      },
    },
  });

  if (!order) {
    console.warn(
      `[cancellation-email] Orden ${orderId} no encontrada; correo no enviado`,
    );
    return;
  }

  const email = String(order.users?.email || "").trim();
  if (!email) {
    console.warn(
      `[cancellation-email] Orden ${orderId} sin email de usuario; correo no enviado`,
    );
    return;
  }

  const products: PurchaseEmailProductRow[] = (order.sales || []).map((sale) => {
    const quantity = Math.max(1, Number(sale.quantity) || 1);
    const lineTotal = Number(sale.total ?? 0);
    const unitFromProduct = Number(sale.products?.price ?? 0);
    const unitPrice = lineTotal > 0 ? lineTotal / quantity : unitFromProduct;

    return {
      name: sale.products?.name || `Producto #${sale.productId}`,
      quantity,
      unitPrice,
      lineTotal: lineTotal > 0 ? lineTotal : unitPrice * quantity,
      imageUrl: resolveProductImageUrl(sale.products?.image_url),
    };
  });

  const productsSubtotal = products.reduce(
    (sum, item) => sum + item.lineTotal,
    0,
  );

  const shippingTotal = (order.shipments || []).reduce((sum, shipment) => {
    const shippingCost = Math.max(0, Number(shipment.shippingCost ?? 0) || 0);
    const rawInsurance = Number(shipment.insuranceCost ?? 0) || 0;
    const insuranceCost =
      Number(shipment.requireInsurance) === 1 || rawInsurance > 0
        ? Math.max(0, rawInsurance)
        : 0;
    return sum + shippingCost + insuranceCost;
  }, 0);

  const grandTotal =
    Number(order.totalAmount) > 0
      ? Number(order.totalAmount)
      : productsSubtotal + shippingTotal;

  const customerName =
    [order.users?.name, order.users?.lastname].filter(Boolean).join(" ").trim() ||
    "cliente";

  const payMethod = String(order.pay_method || "");
  const refundMessage = getCancelRefundMessage(payMethod);

  const html = buildCancellationEmailHtml({
    customerName,
    orderId: Number(order.idOrder),
    payMethod,
    products,
    productsSubtotal,
    shippingTotal,
    grandTotal,
    refundMessage,
    cancelReason: params.cancelReason ?? null,
  });

  const textLines = [
    `Hola, ${customerName}`,
    `Tu pedido #${order.idOrder} fue cancelado correctamente.`,
    "",
    `Productos cancelados (${products.reduce((n, p) => n + p.quantity, 0)}):`,
    ...products.map(
      (p) => `- ${p.name} x${p.quantity} — ${formatMxn(p.lineTotal)}`,
    ),
    "",
    `Subtotal: ${formatMxn(productsSubtotal)}`,
    shippingTotal > 0 ? `Envío/seguros: ${formatMxn(shippingTotal)}` : "",
    `Total a reembolsar: ${formatMxn(grandTotal)}`,
    "",
    `Reembolso: ${refundMessage}`,
  ];

  if (params.cancelReason) {
    textLines.splice(2, 0, "", `Motivo: ${params.cancelReason}`);
  }

  const result = await sendCustomerEmailWithResend({
    to: email,
    subject: `Compra cancelada — Pedido #${order.idOrder} | PCInbox`,
    text: textLines.filter(Boolean).join("\n"),
    html,
  });

  console.log(
    `[cancellation-email] Cancelación enviada a ${email} (orden ${orderId}, resendId=${result.id || "n/a"}, refunded=${params.refunded === true})`,
  );
}

/** Disparo seguro: errores de correo no rompen la cancelación. */
export function sendCancellationEmailSafe(params: {
  orderId: number;
  cancelReason?: string | null;
  refunded?: boolean;
}): void {
  void sendCancellationEmail(params).catch((err) => {
    console.error(
      `[cancellation-email] Falló envío para orden ${params.orderId}:`,
      err?.message || err,
    );
  });
}
