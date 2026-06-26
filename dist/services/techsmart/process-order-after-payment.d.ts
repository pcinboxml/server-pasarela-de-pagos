import { orderHasTechsmartProducts } from "@pcinbox/core";
export { orderHasTechsmartProducts as orderHasTechSmartProducts, orderHasTechsmartProducts, };
/**
 * Tras el pago del cliente NO se envía pedido/guía a TechSmart.
 * Ese flujo lo ejecuta pcinbox_admin (Generar pedido → Vincular guía → Facturar).
 */
export declare function processTechSmartOrderAfterPayment(idOrder: number): Promise<{
    ok: true;
    deferred: true;
    idOrder: number;
    message: string;
}>;
//# sourceMappingURL=process-order-after-payment.d.ts.map