import { type ValidatedPurchaseEntry } from "./checkoutDraft.service";
export declare const ESTAFETA_FIXED_COST = 178;
export declare const PAQUETE_EXPRESS_TARIFAS: readonly [{
    readonly max: 5;
    readonly price: 303;
}, {
    readonly max: 10;
    readonly price: 329;
}, {
    readonly max: 15;
    readonly price: 396;
}];
export type ShippingProductInput = {
    idProduct?: string | number;
    price?: string | number;
    quantity?: string | number;
    providerId?: string | number;
    width?: number | string | null;
    height?: number | string | null;
    largo?: number | string | null;
    storeId?: number | string | null;
    name?: string;
    licenseType?: string | null;
};
export type DeliverySelectionInput = {
    shipping_method: string;
    idAddress?: number | null;
    wantsInsurance?: "si" | "no" | string | null;
    costoEnvioProductByZone?: number | null;
    costoSeguroEnvio?: number | null;
};
export type PaymentAmountValidation = {
    ok: boolean;
    message?: string;
    expectedAmount?: number;
    shippingExtras?: number;
    subtotal?: number;
    dataPurchase?: Record<string, ValidatedPurchaseEntry>;
    dataProduct?: ShippingProductInput[];
};
export declare function calcInsuranceCost(subtotal: number): number;
export declare function calcVolumetricShipping(volumenCm3: number): {
    tarifa: {
        readonly max: 5;
        readonly price: 303;
    } | {
        readonly max: 10;
        readonly price: 329;
    } | {
        readonly max: 15;
        readonly price: 396;
    } | null;
    pesoVolumetrico: number;
    excede: boolean;
    price: number;
};
export declare function sumProductVolume(products: ShippingProductInput[]): number;
export declare function sumGroupSubtotal(products: ShippingProductInput[]): number;
export declare function groupProducts(products: ShippingProductInput[]): Record<string, ShippingProductInput[]>;
export declare function getZoneShippingCost(idAddress: number | null | undefined, userId?: number): Promise<number>;
export declare function calculateGroupCosts(products: ShippingProductInput[], selection: DeliverySelectionInput, userId?: number): Promise<{
    shippingCost: number;
    insuranceCost: number;
    totalExtra: number;
    error?: never;
} | {
    shippingCost: number;
    insuranceCost: number;
    totalExtra: number;
    error: string;
}>;
export declare function resolveProductsFromDatabase(clientProducts: ShippingProductInput[], userId: number): Promise<{
    ok: boolean;
    message?: string;
    products?: ShippingProductInput[];
}>;
export declare function buildValidatedDataPurchase(products: ShippingProductInput[], draftDeliveryGroups: Record<string, DeliverySelectionInput>, userId: number): Promise<{
    ok: boolean;
    message?: string;
    dataPurchase?: Record<string, ValidatedPurchaseEntry>;
    shippingExtras?: number;
}>;
export declare function validatePaymentAmount(amount: number, dataProduct: ShippingProductInput[], dataPurchase: Record<string, DeliverySelectionInput>, userId: number): Promise<PaymentAmountValidation>;
export declare function validateSimpleShippingPayment(amount: number, dataProduct: ShippingProductInput[], userId: number, options?: {
    shipping_method?: string;
    idAddress?: number | null;
    wantsInsurance?: string | null;
}): Promise<PaymentAmountValidation>;
export declare function validatePickupPaymentAmount(amount: number, dataProduct: ShippingProductInput[], userId: number): Promise<PaymentAmountValidation>;
//# sourceMappingURL=shippingCalculation.service.d.ts.map