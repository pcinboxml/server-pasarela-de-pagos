export declare class DicotechValidationError extends Error {
    constructor(message: string);
}
export type DicotechCheckoutItem = {
    idProduct: number;
    idProductExt?: string | null;
    quantity: number;
    providerId?: number | null;
    storeId?: number | string | bigint | null;
};
export declare function validateDicotechStockForCheckoutItems(items: DicotechCheckoutItem[]): Promise<void>;
export declare function validateDicotechStockForOrderSales(sales: Array<{
    quantity: number | null;
    shipments?: {
        storeId?: bigint | number | null;
    } | null;
    products: {
        idProduct: bigint | number;
        idProductExt: string | null;
        providerId: bigint | number;
    };
}>): Promise<void>;
//# sourceMappingURL=stock-validation.service.d.ts.map