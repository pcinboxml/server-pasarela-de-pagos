/**
 * Correo al cliente cuando el pago queda acreditado (`paid` / OpenPay `completed`).
 * Avisa que el pago se reflejará en hasta 24 horas.
 */
export declare function sendPaymentPendingEmail(orderId: number): Promise<void>;
export declare function notifyPaymentPendingEmailFireAndForget(orderId: number): void;
//# sourceMappingURL=payment-pending-email.service.d.ts.map