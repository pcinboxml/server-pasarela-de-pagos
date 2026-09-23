export type ScheduleDebouncedDeliveryEmailParams = {
    orderId: number;
    status: string;
    /** Ignorados a propósito: el correo se consolida a nivel orden. */
    idShipment?: number | null;
    idSale?: number | null;
};
type PendingDeliveryEmail = {
    orderId: number;
    status: string;
    token: string;
    redisKey: string;
    scheduledAt: number;
};
export declare function getDeliveryEmailDebounceMs(): number;
/**
 * Programa un único correo tras X ms sin nuevos cambios de estatus
 * en la misma orden. Persistente vía Redis + BullMQ (o timer local).
 * Sobrevive a refresh/logout del admin.
 */
export declare function scheduleDebouncedDeliveryEmail(params: ScheduleDebouncedDeliveryEmailParams): Promise<void>;
export declare function flushDebouncedDeliveryEmail(job: Pick<PendingDeliveryEmail, "orderId" | "status" | "token" | "redisKey">): Promise<void>;
export {};
//# sourceMappingURL=delivery-email-debounce.service.d.ts.map