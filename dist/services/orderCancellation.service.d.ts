import { order_status } from "@prisma/client";
export declare class OrderCancellationError extends Error {
    statusCode: number;
    constructor(message: string, statusCode?: number);
}
export declare const ORDER_CANCELLATION_WINDOW_MS: number;
export type OrderPaidAtSource = {
    status?: order_status | null;
    updatedAt?: Date | string | null;
};
export declare function resolveOrderPaidAt(order: OrderPaidAtSource): Date | null;
export declare function assertOrderWithinCancellationWindow(order: OrderPaidAtSource): void;
export type CancelOrderWithRefundResult = {
    ok: true;
    message: string;
    refunded: boolean;
    idOrder: number;
    userId: number;
};
export declare function cancelOrderWithRefund(params: {
    idOrder: number;
    userId: number;
}): Promise<CancelOrderWithRefundResult>;
//# sourceMappingURL=orderCancellation.service.d.ts.map