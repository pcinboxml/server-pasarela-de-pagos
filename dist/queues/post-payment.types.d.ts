export type PostPaymentGateway = "openpay" | "mercadopago";
export type PostPaymentJobData = {
    orderId: number;
    gateway: PostPaymentGateway;
    paymentReference?: string | null;
};
//# sourceMappingURL=post-payment.types.d.ts.map