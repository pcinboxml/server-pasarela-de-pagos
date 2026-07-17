import "../config/loadEnv";
import sgMail from "@sendgrid/mail";
export declare function mapBrandToPaymentMethodId(brand: string): string | null;
export declare function parseBigInts(obj: any): any;
export declare const sendEmail: (subject: string, text: string) => Promise<[sgMail.ClientResponse, {}]>;
export declare function calcularVolumen(product: any): number;
export declare function generateNumberFromUUID(length?: number): string;
export declare function generateUniqueTrackingNumber(prismaClient: {
    shipments: {
        findFirst: (args: {
            where: {
                trackingNumber: string;
            };
        }) => Promise<unknown>;
    };
}, length?: number): Promise<string>;
export declare const normalizeStoreId: (storeId: any) => number | null;
export declare function resolveShipmentStoreId(item: {
    storeId?: unknown;
}, newDataPurchase?: Array<{
    storeId?: unknown;
}>): number | null;
type SaleForStoreSync = {
    productId: bigint | number;
    shipmentId?: bigint | number | null;
    shipments?: {
        idShipment?: bigint | number;
        storeId?: number | null;
    } | null;
};
export declare function syncShipmentStoreIdsFromCart(tx: any, userId: bigint | number, sales: SaleForStoreSync[]): Promise<Map<number, number | null>>;
export declare function decrementBranchStockForSales(tx: any, sales: Array<{
    productId: bigint | number;
    quantity: number | null;
    shipments?: {
        storeId?: number | null;
    } | null;
}>, storeIdByProduct?: Map<number, number | null>): Promise<void>;
export {};
//# sourceMappingURL=utils.d.ts.map