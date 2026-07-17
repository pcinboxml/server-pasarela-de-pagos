import type { DeliverySelectionInput } from "./shippingCalculation.service";
export type CheckoutDraftPayload = {
    checkoutMode?: "cart" | "buy_now";
    buyNow?: {
        idProduct: string | number;
        quantity: number;
        storeId?: number | null;
    } | null;
    deliveryGroups?: Record<string, DeliverySelectionInput>;
};
export declare function readCheckoutDraft(userId: number): Promise<CheckoutDraftPayload | null>;
export type ValidatedPurchaseEntry = DeliverySelectionInput & {
    costoEnvioProductByZone: number;
    costoSeguroEnvio: number;
};
export declare function validateDeliverySelectionsAgainstDraft(dataPurchase: Record<string, DeliverySelectionInput>, draft: CheckoutDraftPayload | null, expectedGroupKeys: string[]): {
    ok: boolean;
    message?: string;
};
//# sourceMappingURL=checkoutDraft.service.d.ts.map