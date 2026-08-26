type SaleWithProduct = {
    productId: bigint | number;
    shipmentId?: bigint | number | null;
    quantity: number | null;
    purchaseId?: string | null;
    products: {
        idProduct: bigint | number;
        idProductExt: string | null;
        price: {
            toString(): string;
        } | number;
        providerId: bigint | number;
    };
    shipments?: {
        idShipment?: bigint | number;
        storeId?: bigint | number | null;
        shipping_method?: string | null;
        trackingNumber?: string | null;
    } | null;
};
type OrderShipment = {
    idShipment: bigint | number;
    storeId?: bigint | number | null;
    shipping_method?: string | null;
    trackingNumber?: string | null;
};
export type DicotechPurchaseItem = {
    code: string;
    quantity: number;
    price: number;
    sucursal: string | null;
    storeId: number;
    idProduct: number;
    idShipment: number | null;
    shippingMethod: string | null;
};
export declare function buildDicotechPurchaseItems(sales: SaleWithProduct[], allShipments: OrderShipment[]): Promise<DicotechPurchaseItem[]>;
export declare function createDicotechPurchasesForOrder(params: {
    orderId: number;
    items: DicotechPurchaseItem[];
    allShipments: OrderShipment[];
}): Promise<{
    purchases: {
        idProduct: number;
        purchaseId?: string;
        invoiceNumber?: string;
        trackingNumber?: string;
        raw?: unknown;
    }[];
    trackingSyncFailed: boolean;
}>;
export declare function fulfillDicotechOrderFromSales(params: {
    orderId: number;
    sales: SaleWithProduct[];
    shipments: OrderShipment[];
}): Promise<{
    orderId: number;
    purchases: {
        idProduct: number;
        purchaseId?: string;
        invoiceNumber?: string;
        trackingNumber?: string;
    }[];
    trackingSyncFailed: boolean;
    trackingOnlyRetry: true;
} | {
    orderId: number;
    purchases: {
        idProduct: number;
        purchaseId?: string;
        invoiceNumber?: string;
        trackingNumber?: string;
        raw?: unknown;
    }[];
    trackingSyncFailed: boolean;
} | {
    orderId: number;
    skipped: true;
    purchases: never[];
    trackingSyncFailed: boolean;
}>;
export {};
//# sourceMappingURL=dicotech-order.service.d.ts.map