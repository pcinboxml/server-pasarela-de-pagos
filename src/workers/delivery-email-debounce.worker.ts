import { Job, Worker } from "bullmq";
import { getRedisConnectionOptions, isQueueEnabled } from "../config/redis";
import {
  DELIVERY_EMAIL_DEBOUNCE_QUEUE_NAME,
  type DeliveryEmailDebounceJobData,
} from "../queues/delivery-email-debounce.queue";
import { flushDebouncedDeliveryEmail } from "../services/delivery-email-debounce.service";

let deliveryEmailDebounceWorker: Worker<
  DeliveryEmailDebounceJobData,
  unknown,
  string
> | null = null;

export async function startDeliveryEmailDebounceWorker(): Promise<void> {
  if (!isQueueEnabled() || deliveryEmailDebounceWorker) return;

  const connection = getRedisConnectionOptions();
  if (!connection) return;

  deliveryEmailDebounceWorker = new Worker<
    DeliveryEmailDebounceJobData,
    unknown,
    string
  >(
    DELIVERY_EMAIL_DEBOUNCE_QUEUE_NAME,
    async (job: Job<DeliveryEmailDebounceJobData>) => {
      await flushDebouncedDeliveryEmail(job.data);
    },
    { connection, concurrency: 2 },
  );

  deliveryEmailDebounceWorker.on("completed", (job) => {
    console.log(
      `[worker][delivery-email-debounce] OK job=${job.id} orden=${job.data.orderId}`,
    );
  });

  deliveryEmailDebounceWorker.on("failed", (job, error) => {
    console.error(
      `[worker][delivery-email-debounce] FAIL job=${job?.id}:`,
      error.message,
    );
  });

  console.log("[worker][delivery-email-debounce] iniciado");
}

export async function closeDeliveryEmailDebounceWorker(): Promise<void> {
  if (!deliveryEmailDebounceWorker) return;
  await deliveryEmailDebounceWorker.close();
  deliveryEmailDebounceWorker = null;
}
