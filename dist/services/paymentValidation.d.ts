export type GroupBreakdown = {
    subtotal: number;
    shipping: number;
    insurance: number;
    configured: boolean;
};
export type OrderQuote = {
    productSubtotal: number;
    shippingTotal: number;
    insuranceTotal: number;
    grandTotal: number;
    groups: Record<string, GroupBreakdown>;
};
export declare function calculateOrderQuote(_userId: number, dataProduct: any[], dataPurchase: any, options?: {
    partial?: boolean;
}): Promise<OrderQuote>;
export declare function calculateOrderTotal(userId: number, dataProduct: any[], dataPurchase: any): Promise<{
    productSubtotal: number;
    shippingTotal: number;
    insuranceTotal: number;
    grandTotal: number;
}>;
//# sourceMappingURL=paymentValidation.d.ts.map