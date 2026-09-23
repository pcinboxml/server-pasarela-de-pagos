import { processDicotechOrderAfterPayment } from "./dicotech/process-order-after-payment";
export type RetryDicotechPostPaymentResult = {
    orderId: number;
    dicotech: Awaited<ReturnType<typeof processDicotechOrderAfterPayment>>;
};
/**
 * Reintento manual (admin) del fulfill Dicotech post-pago:
 * create-purchase pendiente y/o set-tracking con purchaseId ya existente.
 */
export declare function retryDicotechPostPayment(orderId: number): Promise<RetryDicotechPostPaymentResult>;
//# sourceMappingURL=retry-dicotech-post-payment.service.d.ts.map