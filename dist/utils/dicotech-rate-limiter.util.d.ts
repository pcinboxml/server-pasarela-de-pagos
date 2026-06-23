export type DicotechRateLimitOperation = "get-product" | "get-product-sheet" | "create-purchase" | "get-purchase" | "set-tracking" | "default";
export declare function resolveDicotechRateLimitOperation(path: string, explicitOperation?: string): DicotechRateLimitOperation;
/** Espera turno según guía Zegucom (Jun 2026) antes de llamar a la API. */
export declare function acquireDicotechRateLimitSlot(path: string, explicitOperation?: string): Promise<DicotechRateLimitOperation>;
/** Para pruebas: reinicia contadores en memoria. */
export declare function resetDicotechRateLimitersForTests(): void;
//# sourceMappingURL=dicotech-rate-limiter.util.d.ts.map