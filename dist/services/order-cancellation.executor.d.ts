export type OrderCancellationGateway = "mercadopago" | "openpay" | "manual";
export declare function resolveOrderCancellationGateway(order: {
    idPayMP: string | null;
    pay_method: string | null;
}): OrderCancellationGateway;
export declare function executeOrderCancellation(params: {
    idOrder: number;
    userId: number;
}): Promise<{
    idOrder: number;
    idUser: number;
    status: "cancelado";
    gateway: OrderCancellationGateway;
}>;
//# sourceMappingURL=order-cancellation.executor.d.ts.map