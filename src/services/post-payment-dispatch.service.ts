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
import { prisma } from "../db/prismaClient";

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
  sales?: SaleRow;
  shipments?: ShipmentRow;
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
  } else {
    console.warn(
      `[post-payment] Cola deshabilitada para orden ${params.orderId}; ejecutando sync.`,
    );
  }

  const sales =
    params.sales ??
    (await prisma.sales.findMany({
      where: { orderId: params.orderId },
      include: { products: true, shipments: true },
    }));

  const shipments =
    params.shipments ??
    (await prisma.shipments.findMany({
      where: { orderId: params.orderId },
    }));

  const result = await processOrderAfterPayment({
    orderId: params.orderId,
    sales,
    shipments,
  });

  return {
    mode: "sync",
    gateway: params.gateway,
    ...result,
  };
}
