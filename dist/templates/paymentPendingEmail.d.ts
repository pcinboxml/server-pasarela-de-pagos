import { formatMxn, payMethodLabel, resolveProductImageUrl } from "./purchaseConfirmationEmail";
export type PaymentPendingEmailProductRow = {
    name: string;
    quantity: number;
    imageUrl: string;
    lineTotal?: number;
};
export declare function paymentPendingEmailSubject(orderId: number | string): string;
export declare function buildPaymentPendingEmailHtml(params: {
    customerName: string;
    orderId: number | string;
    payMethod?: string | null;
    products: PaymentPendingEmailProductRow[];
    grandTotal?: number;
    ctaHref?: string;
    ctaLabel?: string;
}): string;
export { resolveProductImageUrl, formatMxn, payMethodLabel };
//# sourceMappingURL=paymentPendingEmail.d.ts.map