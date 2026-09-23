export declare function normalizeShippingMethod(method?: string | null): string;
export declare function isCourierShippingMethod(method?: string | null): boolean;
export declare function resolveTrackingNumber(...candidates: Array<string | null | undefined>): string;
/**
 * URL pública de rastreo con la guía.
 * Estafeta: portal cs.estafeta.com (abre el resultado de la guía).
 * Paquete Express: página oficial de rastreo (el usuario puede pegar la guía
 * si el sitio no prellena el campo; la guía ya va en el cuerpo del correo).
 */
export declare function buildCourierTrackingUrl(method?: string | null, trackingNumber?: string | null): string | null;
//# sourceMappingURL=courier-shipping.util.d.ts.map