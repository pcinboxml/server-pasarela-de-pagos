import { prisma } from "../db/prismaClient";
import { sendCustomerEmailWithResend } from "../config/resend";
import { cacheSetNx } from "../infra/redis/cache.util";
import {
  buildPaymentPendingEmailHtml,
  formatMxn,
  paymentPendingEmailSubject,
  resolveProductImageUrl,
  type PaymentPendingEmailProductRow,
} from "../templates/paymentPendingEmail";
import { payMethodLabel } from "../templates/purchaseConfirmationEmail";

const DEDUP_TTL_SEC = 60 * 60 * 24 * 30;
const memoryDedup = new Map<string, number>();

function buildDedupeKey(orderId: number): string {
  return `payment-pending-email:order:${orderId}`;
}

async function shouldSendEmail(dedupeKey: string): Promise<boolean> {
  const redisResult = await cacheSetNx(dedupeKey, "1", DEDUP_TTL_SEC);
  if (redisResult === true) return true;
  if (redisResult === false) return false;

  const now = Date.now();
  const lastSent = memoryDedup.get(dedupeKey);
  if (lastSent && now - lastSent < DEDUP_TTL_SEC * 1000) {
    return false;
  }
  memoryDedup.set(dedupeKey, now);
  return true;
}

/**
 * Correo al cliente cuando el pago queda acreditado (`paid` / OpenPay `completed`).
 * Avisa que el pago se reflejará en hasta 24 horas.
 */
export async function sendPaymentPendingEmail(orderId: number): Promise<void> {
  if (!Number.isFinite(orderId) || orderId <= 0) return;

  const dedupeKey = buildDedupeKey(orderId);
  const canSend = await shouldSendEmail(dedupeKey);
  if (!canSend) {
    console.log(
      `[payment-pending-email] Omitido (dedupe) orden ${orderId}`,
    );
    return;
  }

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
    },
  });

  if (!order) {
    console.warn(
      `[payment-pending-email] Orden ${orderId} no encontrada; correo no enviado`,
    );
    return;
  }

  const email = String(order.users?.email || "").trim();
  if (!email) {
    console.warn(
      `[payment-pending-email] Orden ${orderId} sin email de usuario; correo no enviado`,
    );
    return;
  }

  const customerName =
    [order.users?.name, order.users?.lastname].filter(Boolean).join(" ").trim() ||
    "cliente";

  const products: PaymentPendingEmailProductRow[] = (order.sales || []).map(
    (sale) => {
      const quantity = Math.max(1, Number(sale.quantity) || 1);
      const lineTotal = Number(sale.total ?? 0);
      const unitFromProduct = Number(sale.products?.price ?? 0);
      const resolvedLine =
        lineTotal > 0 ? lineTotal : unitFromProduct * quantity;

      return {
        name: sale.products?.name || `Producto #${sale.productId}`,
        quantity,
        imageUrl: resolveProductImageUrl(sale.products?.image_url),
        lineTotal: resolvedLine,
      };
    },
  );

  const grandTotal = Number(order.totalAmount) || 0;
  const payMethod = String(order.pay_method || "");

  const html = buildPaymentPendingEmailHtml({
    customerName,
    orderId: Number(order.idOrder),
    payMethod,
    products,
    grandTotal,
  });

  const textLines = [
    `¡Hola, ${customerName}!`,
    `Recibimos tu pago para la Orden #${order.idOrder}.`,
    `Método: ${payMethodLabel(payMethod)}.`,
    "",
    "El pago se reflejará en un lapso de 24 horas.",
    "Se enviará un correo o mensaje a tu número de teléfono proporcionado.",
    "",
    `Productos (${products.reduce((n, p) => n + p.quantity, 0)}):`,
    ...products.map(
      (p) =>
        `- ${p.name} x${p.quantity}${
          p.lineTotal != null ? ` — ${formatMxn(p.lineTotal)}` : ""
        }`,
    ),
    "",
    grandTotal > 0 ? `Total: ${formatMxn(grandTotal)}` : "",
  ];

  const result = await sendCustomerEmailWithResend({
    to: email,
    subject: paymentPendingEmailSubject(Number(order.idOrder)),
    text: textLines.filter(Boolean).join("\n"),
    html,
  });

  console.log(
    `[payment-pending-email] Enviado a ${email} (orden ${orderId}, resendId=${result.id || "n/a"})`,
  );
}

export function notifyPaymentPendingEmailFireAndForget(orderId: number): void {
  void sendPaymentPendingEmail(orderId).catch((error) => {
    console.error(
      `[payment-pending-email] Error orden ${orderId}:`,
      error instanceof Error ? error.message : error,
    );
  });
}
