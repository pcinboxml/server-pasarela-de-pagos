export type TechSmartCheckoutItem = {
    idProduct: number;
    idProductExt?: string | null;
    quantity: number;
    providerId?: number | null;
};
export declare function validateTechSmartStockForCheckoutItems(items: TechSmartCheckoutItem[]): Promise<void>;
export declare function validateTechSmartStockForOrderSales(sales: Array<{
    quantity: number | null;
    products: {
        idProduct: bigint | number;
        idProductExt: string | null;
        providerId: bigint | number;
    };
}>): Promise<void>;
//# sourceMappingURL=stock-validation.service.d.ts.map