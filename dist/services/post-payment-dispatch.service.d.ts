import { PostPaymentGateway } from "../queues/post-payment.types";
import { processOrderAfterPayment, ProcessOrderAfterPaymentResult } from "./process-order-after-payment.service";
type SaleRow = Parameters<typeof processOrderAfterPayment>[0]["sales"];
type ShipmentRow = Parameters<typeof processOrderAfterPayment>[0]["shipments"];
export type PostPaymentDispatchResult = {
    mode: "queued";
    orderId: number;
    gateway: PostPaymentGateway;
} | ({
    mode: "sync";
    gateway: PostPaymentGateway;
} & ProcessOrderAfterPaymentResult);
export declare function dispatchPostPaymentOrder(params: {
    orderId: number;
    gateway: PostPaymentGateway;
    paymentReference?: string | null;
    sales?: SaleRow;
    shipments?: ShipmentRow;
}): Promise<PostPaymentDispatchResult>;
export {};
//# sourceMappingURL=post-payment-dispatch.service.d.ts.map