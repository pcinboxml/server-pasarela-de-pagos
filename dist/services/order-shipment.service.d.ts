import { shipments_shipping_method } from "@prisma/client";
export declare function resolveShipmentGroupingKey(params: {
    idProduct: number;
    storeId?: unknown;
    providerId: unknown;
    licenseType?: unknown;
    shippingMethod?: unknown;
}): string;
export declare function parseShipmentGroupingKey(key: string): {
    baseGroupKey: string;
    idProduct?: number;
};
export declare function buildCheckoutGroupKey(storeId: unknown, providerId: unknown, licenseType?: unknown): string;
export type PurchaseLineData = {
    idAddress?: number | string | null;
    shipping_method?: string | null;
    seguroEnvio?: boolean;
    wantsInsurance?: string | null;
    costoEnvioProductByZone?: number | null;
    costoSeguroEnvio?: number | null;
};
export type PurchaseGroupEntry = {
    groupKey: string;
    storeId: string;
    provider: string;
    data: PurchaseLineData;
};
export declare function parsePurchaseGroupEntries(dataPurchase: Record<string, unknown>): PurchaseGroupEntry[];
export declare function findPurchaseEntryForProduct(purchaseGroups: PurchaseGroupEntry[], item: {
    storeId?: unknown;
    providerId?: unknown;
    licenseType?: unknown;
}): PurchaseGroupEntry | undefined;
export declare function resolveShipmentCostsFromPurchaseData(data?: PurchaseLineData | null): {
    shippingCost: number;
    insuranceCost: number;
    requireInsurance: number;
};
export type ShipmentProductLine = {
    idProduct?: number;
    storeId?: unknown;
    providerId?: unknown;
    licenseType?: unknown;
};
export type DbProductRow = {
    price: {
        toString(): string;
    } | number | unknown;
    providerId: bigint | number;
    licenseType?: string | null;
};
export declare function loadCheckoutProductMap(productIds: number[]): Promise<Map<number, DbProductRow>>;
export declare function buildShipmentCreateRowsForProductLines(params: {
    orderId: number;
    products: ShipmentProductLine[];
    purchaseGroups: PurchaseGroupEntry[];
    resolveStoreId: (item: ShipmentProductLine) => number | null;
}): {
    orderId: number;
    groupKey: string;
    addressId: number | null;
    status: "procesando";
    storeId: number | null;
    shipping_method: shipments_shipping_method | null;
    createdAt: Date;
    requireInsurance: number;
    shippingCost: number;
    insuranceCost: number;
}[];
export declare function listCheckoutGroupKeysInOrder(products: ShipmentProductLine[]): string[];
type ProductLine = {
    idProduct: number;
    quantity: number;
    price?: number;
    storeId?: unknown;
    licenseType?: unknown;
};
export declare function createOrderSalesAndShipments(params: {
    orderId: number;
    userId: number;
    dataProduct: ProductLine[];
    productMap: Map<number, DbProductRow>;
    purchaseGroups: PurchaseGroupEntry[];
    resolveStoreId?: (item: ShipmentProductLine) => number | null;
}): Promise<{
    shipmentIdByGroupKey: Map<string, number>;
    shipments: {
        createdAt: Date | null;
        status: import("@prisma/client").$Enums.shipments_status | null;
        shipping_method: import("@prisma/client").$Enums.shipments_shipping_method | null;
        orderId: bigint | null;
        idShipment: bigint;
        groupKey: string | null;
        addressId: bigint | null;
        trackingNumber: string | null;
        lastStatus: string | null;
        lastLocation: string | null;
        lastUpdated: Date | null;
        storeId: number | null;
        requireInsurance: number | null;
        shippingCost: import("@prisma/client/runtime/library").Decimal | null;
        insuranceCost: import("@prisma/client/runtime/library").Decimal | null;
    }[];
    sales: {
        userId: bigint;
        createdAt: Date | null;
        status: import("@prisma/client").$Enums.sales_status | null;
        productId: bigint;
        idSale: bigint;
        orderId: bigint;
        shipmentId: bigint | null;
        purchaseId: string | null;
        invoiceNumber: string | null;
        quantity: number | null;
        total: import("@prisma/client/runtime/library").Decimal | null;
        shipStatus: import("@prisma/client").$Enums.shipments_status | null;
        licenseDeliveredAt: Date | null;
        techsmartReference: string | null;
    }[];
}>;
export declare function persistCheckoutSalesAndShipments(params: {
    orderId: number;
    userId: number;
    trustedProducts: Array<{
        idProduct: number | string;
        quantity: number | string;
        price?: number | string;
        storeId?: unknown;
        licenseType?: unknown;
        providerId?: unknown;
    }>;
    purchaseGroups: PurchaseGroupEntry[];
    resolveStoreId: (item: ShipmentProductLine) => number | null;
}): Promise<{
    shipmentIdByGroupKey: Map<string, number>;
    shipments: {
        createdAt: Date | null;
        status: import("@prisma/client").$Enums.shipments_status | null;
        shipping_method: import("@prisma/client").$Enums.shipments_shipping_method | null;
        orderId: bigint | null;
        idShipment: bigint;
        groupKey: string | null;
        addressId: bigint | null;
        trackingNumber: string | null;
        lastStatus: string | null;
        lastLocation: string | null;
        lastUpdated: Date | null;
        storeId: number | null;
        requireInsurance: number | null;
        shippingCost: import("@prisma/client/runtime/library").Decimal | null;
        insuranceCost: import("@prisma/client/runtime/library").Decimal | null;
    }[];
    sales: {
        userId: bigint;
        createdAt: Date | null;
        status: import("@prisma/client").$Enums.sales_status | null;
        productId: bigint;
        idSale: bigint;
        orderId: bigint;
        shipmentId: bigint | null;
        purchaseId: string | null;
        invoiceNumber: string | null;
        quantity: number | null;
        total: import("@prisma/client/runtime/library").Decimal | null;
        shipStatus: import("@prisma/client").$Enums.shipments_status | null;
        licenseDeliveredAt: Date | null;
        techsmartReference: string | null;
    }[];
}>;
export {};
//# sourceMappingURL=order-shipment.service.d.ts.map