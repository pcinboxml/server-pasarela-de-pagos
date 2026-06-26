import { enqueuePostPaymentJob } from "../queues/post-payment.queue";
import {
  PostPaymentGateway,
  PostPaymentJobData,
} from "../queues/post-payment.types";
import { isQueueEnabled } from "../config/redis";
import {
  processOrderAfterPayment,
  ProcessOrderAfterPaymentResult,
} from "./process-order-after-payment.service";

type SaleRow = Parameters<typeof processOrderAfterPayment>[0]["sales"];
type ShipmentRow = Parameters<typeof processOrderAfterPayment>[0]["shipments"];

export type PostPaymentDispatchResult =
  | {
      mode: "queued";
      orderId: number;
      gateway: PostPaymentGateway;
    }
  | ({
      mode: "sync";
      gateway: PostPaymentGateway;
    } & ProcessOrderAfterPaymentResult);

export async function dispatchPostPaymentOrder(params: {
  orderId: number;
  gateway: PostPaymentGateway;
  paymentReference?: string | null;
  sales: SaleRow;
  shipments: ShipmentRow;
}): Promise<PostPaymentDispatchResult> {
  const paymentReference = String(params.paymentReference || "").trim();
  const jobData: PostPaymentJobData = {
    orderId: params.orderId,
    gateway: params.gateway,
    ...(paymentReference ? { paymentReference } : {}),
  };

  if (isQueueEnabled()) {
    const enqueued = await enqueuePostPaymentJob(jobData);
    if (enqueued) {
      return {
        mode: "queued",
        orderId: params.orderId,
        gateway: params.gateway,
      };
    }

    console.warn(
      `[post-payment] Cola no disponible para orden ${params.orderId}; ejecutando sync.`,
    );
  }

  const result = await processOrderAfterPayment({
    orderId: params.orderId,
    sales: params.sales,
    shipments: params.shipments,
  });

  return {
    mode: "sync",
    gateway: params.gateway,
    ...result,
  };
}
