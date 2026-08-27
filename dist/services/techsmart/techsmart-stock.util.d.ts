export declare function shouldUseTechSmartDbStockFallback(error: unknown): boolean;
export declare function resolveTechSmartDbStock(idProduct: number, storeId?: number | string | bigint | null): Promise<number | null>;
export declare function partitionTechSmartItemsByWebService<T extends {
    storeId?: number | string | bigint | null;
}>(items: T[]): Promise<{
    wsItems: T[];
    localItems: T[];
}>;
//# sourceMappingURL=techsmart-stock.util.d.ts.map