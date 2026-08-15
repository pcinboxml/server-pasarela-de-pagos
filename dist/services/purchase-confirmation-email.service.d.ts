/**
 * Envía al comprador el correo de confirmación de compra vía Resend.
 * Pensado para dispararse una sola vez al pasar la orden a `paid`
 * (webhooks Mercado Pago / OpenPay vía paymentWebhook.service).
 */
export declare function sendPurchaseConfirmationEmail(orderId: number): Promise<void>;
//# sourceMappingURL=purchase-confirmation-email.service.d.ts.map