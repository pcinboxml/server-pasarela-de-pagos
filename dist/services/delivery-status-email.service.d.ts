export type NotifyDeliveryStatusParams = {
    orderId: number;
    status: string;
    idShipment?: number | null;
    idSale?: number | null;
    /** `admin` = envío manual desde pcinbox_admin (toda la orden). */
    source?: "auto" | "admin";
    /** Omite deduplicación (reenvío manual). */
    force?: boolean;
};
/**
 * Punto de entrada para correos de estatus de entrega.
 * - Con `idSale` / `idShipment`: correo acotado a ese producto/envío.
 * - Sin scope (debounce automático): un correo de la orden con productos en ese estatus.
 * - `entregado` sin scope: solo cuando toda la orden física está entregada.
 */
export declare function notifyDeliveryStatusEmail(params: NotifyDeliveryStatusParams): Promise<void>;
export declare function notifyDeliveryStatusEmailFireAndForget(params: NotifyDeliveryStatusParams): void;
//# sourceMappingURL=delivery-status-email.service.d.ts.map