export type DicotechBranchMapping = {
    id: number;
    name: string;
};
export declare const DICOTECH_EXTERNAL_STORE_BY_NAME: Record<string, number>;
export declare function loadDicotechBranchesFromDb(): Promise<void>;
export declare function getDicotechBranches(): DicotechBranchMapping[];
/** Resuelve el store de Zegucom (get-product / create-purchase) desde sucursal interna. */
export declare function resolveDicotechZegucomStoreId(internalStoreId?: number | string | bigint | null): Promise<number | null>;
//# sourceMappingURL=branches.service.d.ts.map