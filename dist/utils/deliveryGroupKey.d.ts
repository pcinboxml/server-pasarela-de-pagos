export declare const DIGITAL_DELIVERY_GROUP_SUFFIX = "-digital";
export declare function isDigitalLicenseType(licenseType?: string | null): boolean;
export declare function buildDeliveryGroupKey(params: {
    storeId?: unknown;
    providerId?: unknown;
    licenseType?: unknown;
}): string;
export declare function parseDeliveryGroupKey(rawKey: string): {
    storeId: string;
    providerId: string;
    isDigital: boolean;
};
//# sourceMappingURL=deliveryGroupKey.d.ts.map