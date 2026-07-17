import { processDicotechOrderAfterPayment } from "./dicotech/process-order-after-payment";
import { processTechSmartOrderAfterPayment } from "./techsmart/process-order-after-payment";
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
export type ProcessOrderAfterPaymentResult = {
    orderId: number;
    trackingAssigned: boolean;
    dicotech?: Awaited<ReturnType<typeof processDicotechOrderAfterPayment>>;
    techsmart?: Awaited<ReturnType<typeof processTechSmartOrderAfterPayment>>;
};
export declare function processOrderAfterPayment(params: {
    orderId: number;
    sales: SaleRow[];
    shipments: ShipmentRow[];
}): Promise<ProcessOrderAfterPaymentResult>;
export {};
//# sourceMappingURL=process-order-after-payment.service.d.ts.map