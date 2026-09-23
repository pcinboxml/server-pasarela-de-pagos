export type SaleWithShipment = {
    idSale: bigint | number;
    productId: bigint | number;
    quantity: number | null;
    status?: string | null;
    shipmentId?: bigint | number | null;
    shipments?: {
        idShipment?: bigint | number;
        storeId?: number | null;
        groupKey?: string | null;
    } | null;
};
export declare function loadOrderSalesWithShipments(tx: any, orderId: number): Promise<SaleWithShipment[]>;
export declare function linkSalesToShipments(tx: any, orderId: number): Promise<void>;
export declare function syncShipmentStoreIdsForOrder(tx: any, orderId: number, userId: bigint | number, sales: SaleWithShipment[]): Promise<Map<number, number | null>>;
export declare function decrementProductStockForSales(tx: any, sales: SaleWithShipment[]): Promise<Array<{
    idProduct: number;
    stock: number;
}>>;
export declare function decrementBranchStockForSales(tx: any, sales: SaleWithShipment[], storeIdByProduct?: Map<number, number | null>): Promise<void>;
export declare function clearCartItemsForOrder(tx: any, userId: bigint | number, sales?: SaleWithShipment[]): Promise<void>;
//# sourceMappingURL=paymentFulfillment.service.d.ts.map