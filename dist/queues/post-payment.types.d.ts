export type PostPaymentGateway = "openpay" | "mercadopago";
export type PostPaymentJobData = {
    orderId: number;
    gateway: PostPaymentGateway;
    paymentReference?: string;
};
//# sourceMappingURL=post-payment.types.d.ts.map