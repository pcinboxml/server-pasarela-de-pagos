import { Request } from "express";
import { PaymentWebhookResult } from "./paymentWebhook.service";
type MercadoPagoWebhookEvent = {
    type?: string;
    topic?: string;
    action?: string;
    data?: {
        id?: string | number;
    };
    id?: string | number;
};
export declare function resolveMercadoPagoWebhookUrl(): string;
export declare function parseMercadoPagoWebhookEvent(req: Request): MercadoPagoWebhookEvent;
export declare function extractMercadoPagoPaymentId(event: MercadoPagoWebhookEvent): string | null;
export declare function syncMercadoPagoPaymentById(paymentId: string): Promise<PaymentWebhookResult | null>;
export declare function handleMercadoPagoWebhookRequest(req: Request): Promise<PaymentWebhookResult | null>;
export {};
//# sourceMappingURL=mercadopagoWebhook.service.d.ts.map