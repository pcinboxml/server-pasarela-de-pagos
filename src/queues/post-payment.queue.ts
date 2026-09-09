import { Queue } from "bullmq";
import { getRedisConnectionOptions, isQueueEnabled } from "../config/redis";
import { PostPaymentJobData } from "./post-payment.types";

export const POST_PAYMENT_QUEUE_NAME = "post-payment";

let postPaymentQueue: Queue<PostPaymentJobData, unknown, string> | null = null;

function getPostPaymentMaxAttempts(): number {
  const parsed = Number(process.env.POST_PAYMENT_MAX_ATTEMPTS ?? 5);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 5;
}

export function getPostPaymentQueue(): Queue<
  PostPaymentJobData,
  unknown,
  string
> | null {
  if (!isQueueEnabled()) {
    return null;
  }

  const connection = getRedisConnectionOptions();
  if (!connection) {
    return null;
  }

  if (!postPaymentQueue) {
    postPaymentQueue = new Queue<PostPaymentJobData, unknown, string>(
      POST_PAYMENT_QUEUE_NAME,
      {
        connection,
        defaultJobOptions: {
          attempts: getPostPaymentMaxAttempts(),
          backoff: {
            type: "exponential",
            delay: 30_000,
          },
          removeOnComplete: 100,
          removeOnFail: 500,
        },
      },
    );
  }

  return postPaymentQueue;
}

function isDuplicateJobError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return message.toLowerCase().includes("job") && message.toLowerCase().includes("exist");
}

export async function enqueuePostPaymentJob(
  data: PostPaymentJobData,
): Promise<boolean> {
  const queue = getPostPaymentQueue();
  if (!queue) {
    return false;
  }

  try {
    await queue.add("fulfill", data, {
      // BullMQ: jobId no puede contener ":"
      jobId: `post-payment-${data.orderId}`,
    });

    console.log(
      `[queue][post-payment] Orden ${data.orderId} encolada (${data.gateway}).`,
    );
    return true;
  } catch (error) {
    if (isDuplicateJobError(error)) {
      console.log(
        `[queue][post-payment] Orden ${data.orderId} ya estaba encolada.`,
      );
      return true;
    }

    console.error(
      `[queue][post-payment] No se pudo encolar orden ${data.orderId}:`,
      error instanceof Error ? error.message : error,
    );
    return false;
  }
}

export async function closePostPaymentQueue(): Promise<void> {
  if (!postPaymentQueue) {
    return;
  }

  await postPaymentQueue.close();
  postPaymentQueue = null;
}
