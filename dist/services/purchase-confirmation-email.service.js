"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.sendPurchaseConfirmationEmail = sendPurchaseConfirmationEmail;
const prismaClient_1 = require("../db/prismaClient");
const resend_1 = require("../config/resend");
const purchaseConfirmationEmail_1 = require("../templates/purchaseConfirmationEmail");
function formatDeliveryAddress(address) {
    if (!address)
        return "";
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
 * Suma costos e incluye la dirección formateada.
 */
function aggregateShipmentsForEmail(shipments) {
    const byBlock = new Map();
    for (const shipment of shipments) {
        const method = String(shipment.shipping_method || "").trim() || "none";
        const addressId = shipment.addressId == null ? "null" : String(shipment.addressId);
        // Ignora storeId: varios productos del mismo bloque pueden tener store distinto
        // en filas legacy; método + dirección definen el envío al cliente.
        const key = `${method}|${addressId}`;
        const shippingCost = Math.max(0, Number(shipment.shippingCost ?? 0) || 0);
        const rawInsurance = Number(shipment.insuranceCost ?? 0) || 0;
        const insuranceCost = Number(shipment.requireInsurance) === 1 || rawInsurance > 0
            ? Math.max(0, rawInsurance)
            : 0;
        const addressText = formatDeliveryAddress(shipment.addresses ?? null);
        const existing = byBlock.get(key);
        if (existing) {
            existing.shippingCost += shippingCost;
            existing.insuranceCost += insuranceCost;
            if (!existing.addressText && addressText) {
                existing.addressText = addressText;
            }
            continue;
        }
        byBlock.set(key, {
            label: (0, purchaseConfirmationEmail_1.shippingMethodLabel)(shipment.shipping_method),
            shippingCost,
            insuranceCost,
            addressText,
        });
    }
    return Array.from(byBlock.values());
}
/**
 * Envía al comprador el correo de confirmación de compra vía Resend.
 * Pensado para dispararse una sola vez al pasar la orden a `paid`
 * (webhooks Mercado Pago / OpenPay vía paymentWebhook.service).
 */
async function sendPurchaseConfirmationEmail(orderId) {
    if (!Number.isFinite(orderId) || orderId <= 0)
        return;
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
            shipments: {
                include: {
                    addresses: true,
                },
            },
        },
    });
    if (!order) {
        console.warn(`[purchase-email] Orden ${orderId} no encontrada; correo no enviado`);
        return;
    }
    const email = String(order.users?.email || "").trim();
    if (!email) {
        console.warn(`[purchase-email] Orden ${orderId} sin email de usuario; correo no enviado`);
        return;
    }
    const products = (order.sales || []).map((sale) => {
        const quantity = Math.max(1, Number(sale.quantity) || 1);
        const lineTotal = Number(sale.total ?? 0);
        const unitFromProduct = Number(sale.products?.price ?? 0);
        const unitPrice = lineTotal > 0 ? lineTotal / quantity : unitFromProduct;
        return {
            name: sale.products?.name || `Producto #${sale.productId}`,
            quantity,
            unitPrice,
            lineTotal: lineTotal > 0 ? lineTotal : unitPrice * quantity,
            imageUrl: (0, purchaseConfirmationEmail_1.resolveProductImageUrl)(sale.products?.image_url),
        };
    });
    const shipments = aggregateShipmentsForEmail(order.shipments || []);
    const productsSubtotal = products.reduce((sum, item) => sum + item.lineTotal, 0);
    const shippingTotal = shipments.reduce((sum, item) => sum + item.shippingCost + item.insuranceCost, 0);
    const grandTotal = Number(order.totalAmount) > 0
        ? Number(order.totalAmount)
        : productsSubtotal + shippingTotal;
    const customerName = [order.users?.name, order.users?.lastname].filter(Boolean).join(" ").trim() ||
        "cliente";
    const html = (0, purchaseConfirmationEmail_1.buildPurchaseConfirmationHtml)({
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
        `Gracias por tu compra en PCInbox. Pedido #${order.idOrder}.`,
        "",
        `Productos (${products.reduce((n, p) => n + p.quantity, 0)}):`,
        ...products.map((p) => `- ${p.name} x${p.quantity} — ${(0, purchaseConfirmationEmail_1.formatMxn)(p.lineTotal)}`),
    ];
    if (shipments.length > 0) {
        textLines.push("", "Envío y extras:");
        for (const s of shipments) {
            if (s.shippingCost > 0) {
                textLines.push(`- ${s.label}: ${(0, purchaseConfirmationEmail_1.formatMxn)(s.shippingCost)}`);
            }
            else if (s.label === "Recoger en sucursal" ||
                s.label === "Entrega digital (licencia)") {
                textLines.push(`- ${s.label}`);
            }
            if (s.addressText) {
                textLines.push(`  Dirección: ${s.addressText}`);
            }
            if (s.insuranceCost > 0) {
                textLines.push(`- Seguro de envío: ${(0, purchaseConfirmationEmail_1.formatMxn)(s.insuranceCost)}`);
            }
        }
    }
    textLines.push("", `Subtotal: ${(0, purchaseConfirmationEmail_1.formatMxn)(productsSubtotal)}`, shippingTotal > 0 ? `Envío/seguros: ${(0, purchaseConfirmationEmail_1.formatMxn)(shippingTotal)}` : "", `Total pagado: ${(0, purchaseConfirmationEmail_1.formatMxn)(grandTotal)}`);
    const result = await (0, resend_1.sendCustomerEmailWithResend)({
        to: email,
        subject: `Gracias por tu compra — Pedido #${order.idOrder} | PCInbox`,
        text: textLines.filter(Boolean).join("\n"),
        html,
    });
    console.log(`[purchase-email] Confirmación enviada a ${email} (orden ${orderId}, resendId=${result.id || "n/a"})`);
}
//# sourceMappingURL=purchase-confirmation-email.service.js.map