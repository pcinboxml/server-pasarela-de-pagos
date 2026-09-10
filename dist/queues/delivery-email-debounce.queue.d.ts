import { Queue } from "bullmq";
export declare const DELIVERY_EMAIL_DEBOUNCE_QUEUE_NAME = "delivery-email-debounce";
export type DeliveryEmailDebounceJobData = {
    orderId: number;
    status: string;
    token: string;
    redisKey: string;
};
export declare function getDeliveryEmailDebounceQueue(): Queue<DeliveryEmailDebounceJobData, unknown, string> | null;
/** Encola (o reemplaza) un envío retrasado. Sobrevive reinicios si Redis/BullMQ están activos. */
export declare function enqueueDebouncedDeliveryEmail(data: DeliveryEmailDebounceJobData, delayMs: number): Promise<boolean>;
export declare function closeDeliveryEmailDebounceQueue(): Promise<void>;
//# sourceMappingURL=delivery-email-debounce.queue.d.ts.map