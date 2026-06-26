export type PostPaymentGateway = "openpay" | "mercadopago";

export type PostPaymentJobData = {
  orderId: number;
  gateway: PostPaymentGateway;
  paymentReference?: string;
};
