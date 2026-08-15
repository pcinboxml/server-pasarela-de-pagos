import { order_pay_method, order_status, shipments_status } from "@prisma/client";
export type PaymentWebhookProvider = "openpay" | "mercadopago";
export type PaymentWebhookInput = {
    provider: PaymentWebhookProvider;
    orderId: number;
    userId?: number | undefined;
    payMethod: order_pay_method;
    orderStatus: order_status;
    externalPaymentId?: string | undefined;
    paymentPlan?: number | null | undefined;
    updatedAt?: Date | string | undefined;
    paidAmount?: number | undefined;
};
export type PaymentWebhookResult = {
    processed: boolean;
    skipped: boolean;
    reason?: string;
    orderId: number;
    userId?: number;
    payMethod?: order_pay_method;
    totalAmount?: number | null;
    statusPay?: order_status;
    statusShip?: shipments_status;
    stockUpdates: Array<{
        idProduct: number;
        stock: number;
    }>;
    notifyClient: boolean;
    /** true solo en la primera transición a paid (evita reenvíos en retries). */
    purchaseEmailEligible?: boolean;
};
export declare function mapOpenPayTransactionToOrderStatus(eventType: string, transactionStatus: string): order_status | null;
export declare function mapMercadoPagoStatusToOrderStatus(status: string | undefined): order_status | null;
export declare function isMercadoPagoWebhookActionable(status: string | undefined): boolean;
export declare function processPaymentWebhook(input: PaymentWebhookInput): Promise<PaymentWebhookResult>;
export declare function emitPaymentWebhookSideEffects(result: PaymentWebhookResult): void;
//# sourceMappingURL=paymentWebhook.service.d.ts.map