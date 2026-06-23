import { DICOTECH_PROVIDER_ID } from "../constants/dicotech.constants";
import { TECHSMART_PROVIDER_ID } from "../constants/techsmart.constants";
export type CheckoutStockItem = {
    idProduct: number;
    idProductExt?: string | null;
    quantity: number;
    providerId?: number | null;
    storeId?: number | string | bigint | null;
};
export type CheckoutStockValidationContext = {
    authHeader?: string;
};
export declare class CheckoutStockValidationError extends Error {
    constructor(message: string);
}
export declare function validateCheckoutStockForItems(items: CheckoutStockItem[], context?: CheckoutStockValidationContext): Promise<void>;
export declare function validateCheckoutStockForOrderSales(sales: Array<{
    quantity: number | null;
    shipments?: {
        storeId?: bigint | number | null;
    } | null;
    products: {
        idProduct: bigint | number;
        idProductExt: string | null;
        providerId: bigint | number;
    };
}>, context?: CheckoutStockValidationContext): Promise<void>;
export type OrderSaleWithProduct = {
    quantity: number | null;
    shipments?: {
        storeId?: bigint | number | null;
    } | null;
    products: {
        idProduct: bigint | number;
        idProductExt: string | null;
        providerId: bigint | number;
    };
};
export declare function shouldBlockCheckoutOnStockError(error: unknown): boolean;
/**
 * Valida stock antes de fulfillment en webhook.
 * Si el proveedor externo no responde, no bloquea el pago ni el registro en BD.
 */
export declare function validateOrderStockBeforeWebhookFulfillment(idOrder: number, sales: OrderSaleWithProduct[]): Promise<boolean>;
export { DICOTECH_PROVIDER_ID, TECHSMART_PROVIDER_ID, };
//# sourceMappingURL=checkout-stock-validation.service.d.ts.map