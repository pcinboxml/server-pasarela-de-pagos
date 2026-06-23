export type TechSmartExistenciaResult = {
    Existencia: string | number;
    Descripcion?: string;
    source?: "techsmart_ws" | "db_fallback";
};
export declare function hasTechSmartWsCredentials(): boolean;
export declare function fetchTechSmartExistencia(idProductExt: string, options?: {
    idProduct?: number;
    authHeader?: string;
    storeId?: number | string | bigint | null;
}): Promise<TechSmartExistenciaResult>;
//# sourceMappingURL=techsmart-existencia.service.d.ts.map