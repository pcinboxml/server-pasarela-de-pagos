import { orderHasDicotechProducts } from "@pcinbox/core";
export { orderHasDicotechProducts };
type SaleRow = {
    productId: bigint | number;
    shipmentId?: bigint | number | null;
    quantity: number | null;
    purchaseId?: string | null;
    products?: {
        providerId?: bigint | number | null;
        idProductExt?: string | null;
        price?: {
            toString(): string;
        } | number;
        idProduct?: bigint | number;
    } | null;
    shipments?: {
        idShipment?: bigint | number;
        storeId?: bigint | number | null;
        shipping_method?: string | null;
        trackingNumber?: string | null;
    } | null;
};
type ShipmentRow = {
    idShipment: bigint | number;
    storeId?: bigint | number | null;
    shipping_method?: string | null;
    trackingNumber?: string | null;
};
export declare function processDicotechOrderAfterPayment(orderId: number, sales: SaleRow[], shipments: ShipmentRow[]): Promise<{
    ok: true;
    skipped: true;
    orderId: number;
    error?: never;
} | {
    orderId: number;
    skipped: true;
    purchases: never[];
    trackingSyncFailed: boolean;
    ok: true;
    error?: never;
} | {
    orderId: number;
    error: string;
    purchases: {
        idProduct: number;
        purchaseId?: string;
        invoiceNumber?: string;
        trackingNumber?: string;
    }[];
    trackingSyncFailed: boolean;
    trackingOnlyRetry: true;
    ok: false;
    skipped?: never;
} | {
    orderId: number;
    error: string;
    purchases: {
        idProduct: number;
        purchaseId?: string;
        invoiceNumber?: string;
        trackingNumber?: string;
        raw?: unknown;
    }[];
    trackingSyncFailed: boolean;
    ok: false;
    skipped?: never;
} | {
    orderId: number;
    error: string;
    skipped: true;
    purchases: never[];
    trackingSyncFailed: boolean;
    ok: false;
} | {
    orderId: number;
    purchases: {
        idProduct: number;
        purchaseId?: string;
        invoiceNumber?: string;
        trackingNumber?: string;
    }[];
    trackingSyncFailed: boolean;
    trackingOnlyRetry: true;
    ok: true;
    skipped?: never;
    error?: never;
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
    ok: true;
    skipped?: never;
    error?: never;
} | {
    ok: false;
    orderId: number;
    error: string;
    skipped?: never;
}>;
//# sourceMappingURL=process-order-after-payment.d.ts.map