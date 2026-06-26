import { Job, Worker } from "bullmq";
import { getRedisConnectionOptions, isQueueEnabled } from "../config/redis";
import { prisma } from "../db/prismaClient";
import {
  POST_PAYMENT_QUEUE_NAME,
} from "../queues/post-payment.queue";
import { PostPaymentJobData } from "../queues/post-payment.types";
import { processOrderAfterPayment } from "../services/process-order-after-payment.service";
import { notifyOperationalAlertFireAndForget } from "../utils/operational-alert.util";

let postPaymentWorker: Worker<PostPaymentJobData, unknown, string> | null = null;

function getPostPaymentConcurrency(): number {
  const parsed = Number(process.env.POST_PAYMENT_QUEUE_CONCURRENCY ?? 2);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 2;
}

async function handlePostPaymentJob(job: Job<PostPaymentJobData>) {
  const { orderId, gateway, paymentReference } = job.data;

  console.log(
    `[worker][post-payment] Procesando orden ${orderId} (${gateway}) intento ${job.attemptsMade + 1}/${job.opts.attempts ?? 1}${paymentReference ? ` ref=${paymentReference}` : ""}`,
  );

  const sales = await prisma.sales.findMany({
    where: { orderId },
    include: { products: true, shipments: true },
  });

  const shipments = await prisma.shipments.findMany({
    where: { orderId },
  });

  if (sales.length === 0) {
    console.warn(
      `[worker][post-payment] Orden ${orderId} sin sales; job omitido.`,
    );
    return { skipped: true, orderId };
  }

  const result = await processOrderAfterPayment({
    orderId,
    sales,
    shipments,
  });

  if (result.dicotech && !result.dicotech.ok) {
    throw new Error(
      result.dicotech.error ||
        `Post-pago Dicotech incompleto para orden ${orderId}`,
    );
  }

  return result;
}

export async function startPostPaymentWorker(): Promise<void> {
  if (!isQueueEnabled() || postPaymentWorker) {
    return;
  }

  const connection = getRedisConnectionOptions();
  if (!connection) {
    console.warn(
      "[worker][post-payment] Redis no disponible; worker no iniciado.",
    );
    return;
  }

  postPaymentWorker = new Worker<PostPaymentJobData, unknown, string>(
    POST_PAYMENT_QUEUE_NAME,
    handlePostPaymentJob,
    {
      connection,
      concurrency: getPostPaymentConcurrency(),
    },
  );

  postPaymentWorker.on("completed", (job) => {
    console.log(
      `[worker][post-payment] Orden ${job.data.orderId} completada (job ${job.id}).`,
    );
  });

  postPaymentWorker.on("failed", (job, error) => {
    const orderId = job?.data.orderId ?? "desconocida";
    const attempts = job?.opts.attempts ?? 1;
    const isFinalAttempt =
      job != null && job.attemptsMade + 1 >= Number(attempts);

    console.error(
      `[worker][post-payment] Orden ${orderId} falló:`,
      error.message,
    );

    if (isFinalAttempt) {
      notifyOperationalAlertFireAndForget({
        level: "error",
        context: "post-payment",
        message: `Post-pago falló definitivamente para orden ${orderId}`,
        details: {
          orderId: job?.data.orderId,
          gateway: job?.data.gateway,
          paymentReference: job?.data.paymentReference,
          attempts: job?.attemptsMade,
          error: error.message,
        },
        dedupeKey: `post-payment-failed:${orderId}`,
      });
    }
  });

  console.log(
    `[worker][post-payment] Worker activo (concurrency=${getPostPaymentConcurrency()}).`,
  );
}

export async function stopPostPaymentWorker(): Promise<void> {
  if (!postPaymentWorker) {
    return;
  }

  await postPaymentWorker.close();
  postPaymentWorker = null;
}
