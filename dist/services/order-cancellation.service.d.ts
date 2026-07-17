import { CanCancelOrderResult } from "@pcinbox/core";
export declare function getAdminOrderCancellationStatus(idOrder: number): Promise<(CanCancelOrderResult & {
    idUser: number | null;
}) | null>;
export declare function getOrderCancellationStatus(idOrder: number, userId: number): Promise<CanCancelOrderResult | null>;
export declare function assertOrderCancellable(idOrder: number, userId: number): Promise<void>;
//# sourceMappingURL=order-cancellation.service.d.ts.map