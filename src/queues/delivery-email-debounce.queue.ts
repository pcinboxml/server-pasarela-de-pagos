import { Queue } from "bullmq";
import { getRedisConnectionOptions, isQueueEnabled } from "../config/redis";

export const DELIVERY_EMAIL_DEBOUNCE_QUEUE_NAME = "delivery-email-debounce";

export type DeliveryEmailDebounceJobData = {
  orderId: number;
  status: string;
  idShipment?: number | null;
  idSale?: number | null;
  token: string;
  redisKey: string;
};

let deliveryEmailDebounceQueue: Queue<
  DeliveryEmailDebounceJobData,
  unknown,
  string
> | null = null;

export function getDeliveryEmailDebounceQueue(): Queue<
  DeliveryEmailDebounceJobData,
  unknown,
  string
> | null {
  if (!isQueueEnabled()) return null;

  const connection = getRedisConnectionOptions();
  if (!connection) return null;

  if (!deliveryEmailDebounceQueue) {
    deliveryEmailDebounceQueue = new Queue<
      DeliveryEmailDebounceJobData,
      unknown,
      string
    >(DELIVERY_EMAIL_DEBOUNCE_QUEUE_NAME, {
      connection,
      defaultJobOptions: {
        attempts: 3,
        backoff: { type: "exponential", delay: 5_000 },
        removeOnComplete: 200,
        removeOnFail: 500,
      },
    });
  }

  return deliveryEmailDebounceQueue;
}

function toJobId(redisKey: string): string {
  return redisKey.replace(/[^a-zA-Z0-9_-]/g, "-").slice(0, 120);
}

/** Encola (o reemplaza) un envío retrasado. Sobrevive reinicios si Redis/BullMQ están activos. */
export async function enqueueDebouncedDeliveryEmail(
  data: DeliveryEmailDebounceJobData,
  delayMs: number,
): Promise<boolean> {
  const queue = getDeliveryEmailDebounceQueue();
  if (!queue) return false;

  const jobId = toJobId(data.redisKey);

  try {
    const existing = await queue.getJob(jobId);
    if (existing) {
      await existing.remove();
    }

    await queue.add("flush", data, {
      jobId,
      delay: Math.max(0, delayMs),
    });

    console.log(
      `[queue][delivery-email-debounce] Orden ${data.orderId} status=${data.status} en ${delayMs}ms`,
    );
    return true;
  } catch (error) {
    console.error(
      `[queue][delivery-email-debounce] No se pudo encolar:`,
      error instanceof Error ? error.message : error,
    );
    return false;
  }
}

export async function closeDeliveryEmailDebounceQueue(): Promise<void> {
  if (!deliveryEmailDebounceQueue) return;
  await deliveryEmailDebounceQueue.close();
  deliveryEmailDebounceQueue = null;
}
