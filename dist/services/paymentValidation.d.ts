import { type GroupShippingEligibility } from "./shipping-eligibility.service";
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
    eligibility?: Record<string, GroupShippingEligibility>;
};
export type DeliveryValidationIssue = {
    groupKey: string;
    label: string;
    code: "missing_group" | "missing_method" | "missing_address" | "stale_group";
    message: string;
};
export type DeliveryProductGroup = {
    groupKey: string;
    storeId: string;
    providerId: number;
    label: string;
    subtotal: number;
    products: any[];
};
export declare function buildProductGroups(dataProduct: any[]): Promise<Record<string, {
    storeId: string;
    providerId: number;
    products: any[];
    subtotal: number;
}>>;
/** Solo entradas de dataPurchase que corresponden a grupos del carrito actual (BD). */
export declare function sanitizeDataPurchaseForProducts(dataProduct: any[], dataPurchase: Record<string, any> | undefined): Promise<Record<string, any>>;
export declare function getCheckoutProviderIdsFromProducts(dataProduct: any[]): Promise<Set<number>>;
export declare function calculateShippingEligibility(dataProduct: any[]): Promise<{
    productSubtotal: number;
    eligibility: Record<string, GroupShippingEligibility>;
    groups: DeliveryProductGroup[];
}>;
export declare function validateDeliveryConfiguration(dataProduct: any[], dataPurchase: Record<string, any> | undefined): Promise<{
    valid: boolean;
    groups: DeliveryProductGroup[];
    issues: DeliveryValidationIssue[];
}>;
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