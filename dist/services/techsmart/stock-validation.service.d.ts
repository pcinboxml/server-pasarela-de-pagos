export type TechSmartCheckoutItem = {
    idProduct: number;
    idProductExt?: string | null;
    quantity: number;
    providerId?: number | null;
    storeId?: number | string | bigint | null;
};
export type TechSmartStockValidationContext = {
    authHeader?: string;
};
export declare function validateTechSmartStockForCheckoutItems(items: TechSmartCheckoutItem[], _context?: TechSmartStockValidationContext): Promise<void>;
export declare function validateTechSmartStockForOrderSales(sales: Array<{
    quantity: number | null;
    products: {
        idProduct: bigint | number;
        idProductExt: string | null;
        providerId: bigint | number;
    };
}>, context?: TechSmartStockValidationContext): Promise<void>;
//# sourceMappingURL=stock-validation.service.d.ts.map