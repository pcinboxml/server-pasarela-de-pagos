export declare const LEON_MIN_ORDER_AMOUNT = 1000;
export declare const LEON_DELIVERY_CITIES: string[];
declare const TARIFAS_PAQUETE_EXPRESS: {
    max: number;
    price: number;
}[];
declare const ESTAFETA_SHIPPING_PRICE = 178;
export type ShippingMethodEligibility = {
    available: boolean;
    estimatedCost?: number | null;
    exceeded?: boolean;
    volumetricKg?: number;
    minOrder?: number;
    reason?: string;
};
export type GroupShippingEligibility = {
    providerId: number;
    storeId: string;
    subtotal: number;
    volumetricKg: number;
    methods: {
        sucursal: ShippingMethodEligibility;
        envioLeon: ShippingMethodEligibility;
        paqueteexpress: ShippingMethodEligibility;
        estafeta: ShippingMethodEligibility;
        digital: ShippingMethodEligibility;
    };
    insuranceAvailable: boolean;
};
export declare function isLeonDeliveryCity(city: string | null | undefined): boolean;
export declare function computeVolumetricKg(products: Array<{
    largo?: number | null;
    width?: number | null;
    height?: number | null;
    quantity: number;
}>): number;
export declare function buildGroupShippingEligibility(group: {
    storeId: string;
    providerId: number;
    subtotal: number;
    products: Array<{
        name?: string | null;
        sku?: string | null;
        description?: string | null;
        providerId?: number | null;
        licenseType?: string | null;
        largo?: number | null;
        width?: number | null;
        height?: number | null;
        quantity: number;
    }>;
}): GroupShippingEligibility;
export declare function validateAddressForShippingMethod(shippingMethod: string, idAddress: number | null | undefined, group: {
    providerId: number;
    subtotal: number;
}): Promise<void>;
export { TARIFAS_PAQUETE_EXPRESS, ESTAFETA_SHIPPING_PRICE };
//# sourceMappingURL=shipping-eligibility.service.d.ts.map