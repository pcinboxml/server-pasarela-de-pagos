type ProductLike = {
    name?: string | null;
    sku?: string | null;
    description?: string | null;
    providerId?: number | string | null;
    quantity?: number | string | null;
    categoryName?: string | null;
    largo?: number | string | null;
    width?: number | string | null;
    height?: number | string | null;
};
export declare function isTechSmartGabineteProduct(product: ProductLike): boolean;
export declare function splitProductsByTechSmartGabinete<T extends ProductLike>(products: T[]): {
    gabineteUnits: T[];
    otherProducts: T[];
};
export declare function sumInsuranceForProducts(products: ReadonlyArray<{
    price?: number | string;
    quantity?: number | string;
}>, ratePer1000: number): number;
/** Seguro: cada gabinete TechSmart por unidad; el resto del grupo en un solo bloque. */
export declare function sumInsuranceWithGabineteUnits(gabineteUnits: ReadonlyArray<{
    price?: number | string;
    quantity?: number | string;
}>, otherProducts: ReadonlyArray<{
    price?: number | string;
    quantity?: number | string;
}>, ratePer1000: number): number;
export declare function isPaqueteExpressAvailableForGroup(products: ProductLike[]): boolean;
export declare function isEstafetaAvailableForGroup(products: ProductLike[]): boolean;
export declare function isCarrierMethodAvailableForProducts(products: ProductLike[], method: string): boolean;
export {};
//# sourceMappingURL=techsmart-gabinete-shipping.util.d.ts.map