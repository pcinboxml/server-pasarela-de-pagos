export type PaymentWebhookGateway = "openpay" | "mercadopago";
export type RegisterWebhookEventParams = {
    gateway: PaymentWebhookGateway;
    eventId: string;
    orderId?: number | null;
};
export type RegisterWebhookEventResult = "new" | "duplicate";
export declare function registerWebhookEvent(params: RegisterWebhookEventParams): Promise<RegisterWebhookEventResult>;
export declare function buildOpenPayWebhookEventId(event: {
    type?: string;
    transaction?: {
        id?: string;
        order_id?: string | number;
    };
}): string;
export declare function buildMercadoPagoWebhookEventId(paymentId: string, event: {
    action?: string;
    type?: string;
}): string;
//# sourceMappingURL=webhook-dedup.service.d.ts.map