"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.sendPaymentPendingEmail = sendPaymentPendingEmail;
exports.notifyPaymentPendingEmailFireAndForget = notifyPaymentPendingEmailFireAndForget;
const prismaClient_1 = require("../db/prismaClient");
const resend_1 = require("../config/resend");
const cache_util_1 = require("../infra/redis/cache.util");
const paymentPendingEmail_1 = require("../templates/paymentPendingEmail");
const purchaseConfirmationEmail_1 = require("../templates/purchaseConfirmationEmail");
const DEDUP_TTL_SEC = 60 * 60 * 24 * 30;
const memoryDedup = new Map();
function buildDedupeKey(orderId) {
    return `payment-pending-email:order:${orderId}`;
}
async function shouldSendEmail(dedupeKey) {
    const redisResult = await (0, cache_util_1.cacheSetNx)(dedupeKey, "1", DEDUP_TTL_SEC);
    if (redisResult === true)
        return true;
    if (redisResult === false)
        return false;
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
async function sendPaymentPendingEmail(orderId) {
    if (!Number.isFinite(orderId) || orderId <= 0)
        return;
    const dedupeKey = buildDedupeKey(orderId);
    const canSend = await shouldSendEmail(dedupeKey);
    if (!canSend) {
        console.log(`[payment-pending-email] Omitido (dedupe) orden ${orderId}`);
        return;
    }
    const order = await prismaClient_1.prisma.order.findFirst({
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
        console.warn(`[payment-pending-email] Orden ${orderId} no encontrada; correo no enviado`);
        return;
    }
    const email = String(order.users?.email || "").trim();
    if (!email) {
        console.warn(`[payment-pending-email] Orden ${orderId} sin email de usuario; correo no enviado`);
        return;
    }
    const customerName = [order.users?.name, order.users?.lastname].filter(Boolean).join(" ").trim() ||
        "cliente";
    const products = (order.sales || []).map((sale) => {
        const quantity = Math.max(1, Number(sale.quantity) || 1);
        const lineTotal = Number(sale.total ?? 0);
        const unitFromProduct = Number(sale.products?.price ?? 0);
        const resolvedLine = lineTotal > 0 ? lineTotal : unitFromProduct * quantity;
        return {
            name: sale.products?.name || `Producto #${sale.productId}`,
            quantity,
            imageUrl: (0, paymentPendingEmail_1.resolveProductImageUrl)(sale.products?.image_url),
            lineTotal: resolvedLine,
        };
    });
    const grandTotal = Number(order.totalAmount) || 0;
    const payMethod = String(order.pay_method || "");
    const html = (0, paymentPendingEmail_1.buildPaymentPendingEmailHtml)({
        customerName,
        orderId: Number(order.idOrder),
        payMethod,
        products,
        grandTotal,
    });
    const textLines = [
        `¡Hola, ${customerName}!`,
        `Recibimos tu pago para la Orden #${order.idOrder}.`,
        `Método: ${(0, purchaseConfirmationEmail_1.payMethodLabel)(payMethod)}.`,
        "",
        "El pago se reflejará en un lapso de 24 horas.",
        "Se enviará un correo o mensaje a tu número de teléfono proporcionado.",
        "",
        `Productos (${products.reduce((n, p) => n + p.quantity, 0)}):`,
        ...products.map((p) => `- ${p.name} x${p.quantity}${p.lineTotal != null ? ` — ${(0, paymentPendingEmail_1.formatMxn)(p.lineTotal)}` : ""}`),
        "",
        grandTotal > 0 ? `Total: ${(0, paymentPendingEmail_1.formatMxn)(grandTotal)}` : "",
    ];
    const result = await (0, resend_1.sendCustomerEmailWithResend)({
        to: email,
        subject: (0, paymentPendingEmail_1.paymentPendingEmailSubject)(Number(order.idOrder)),
        text: textLines.filter(Boolean).join("\n"),
        html,
    });
    console.log(`[payment-pending-email] Enviado a ${email} (orden ${orderId}, resendId=${result.id || "n/a"})`);
}
function notifyPaymentPendingEmailFireAndForget(orderId) {
    void sendPaymentPendingEmail(orderId).catch((error) => {
        console.error(`[payment-pending-email] Error orden ${orderId}:`, error instanceof Error ? error.message : error);
    });
}
//# sourceMappingURL=payment-pending-email.service.js.map