export declare function buildCheckoutGroupKey(storeId: unknown, providerId: unknown): string;
export type PurchaseGroupEntry = {
    storeId: string;
    provider: string;
    data: {
        idAddress?: number | string | null;
        shipping_method?: string | null;
        seguroEnvio?: boolean;
    };
};
export declare function parsePurchaseGroupEntries(dataPurchase: Record<string, unknown>): PurchaseGroupEntry[];
type ProductLine = {
    idProduct: number;
    quantity: number;
    price?: number;
    storeId?: unknown;
};
type DbProductRow = {
    price: {
        toString(): string;
    } | number | unknown;
    providerId: bigint | number;
};
export declare function createOrderSalesAndShipments(params: {
    orderId: number;
    userId: number;
    dataProduct: ProductLine[];
    productMap: Map<number, DbProductRow>;
    purchaseGroups: PurchaseGroupEntry[];
}): Promise<{
    shipmentIdByGroupKey: Map<string, number>;
    shipments: {
        createdAt: Date | null;
        status: import("@prisma/client").$Enums.shipments_status | null;
        shipping_method: import("@prisma/client").$Enums.shipments_shipping_method | null;
        orderId: bigint | null;
        idShipment: bigint;
        addressId: bigint | null;
        trackingNumber: string | null;
        lastStatus: string | null;
        lastLocation: string | null;
        lastUpdated: Date | null;
        storeId: number | null;
        requireInsurance: number | null;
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
        techsmartReference: string | null;
        quantity: number | null;
        total: import("@prisma/client/runtime/library").Decimal | null;
    }[];
}>;
export {};
//# sourceMappingURL=order-shipment.service.d.ts.map