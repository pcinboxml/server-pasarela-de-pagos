import { Job, Worker } from "bullmq";
import { getRedisConnectionOptions, isQueueEnabled } from "../config/redis";
import {
  POS_NOTIFY_QUEUE_NAME,
  deliverPosCompletion,
  type PosNotifyJob,
} from "../services/posNotify.service";

let posNotifyWorker: Worker<PosNotifyJob, unknown, string> | null = null;

/** Reintenta avisar a pcinbox-server de pagos de links POS cuando el primer aviso falló. */
export async function startPosNotifyWorker(): Promise<void> {
  if (!isQueueEnabled() || posNotifyWorker) return;
  const connection = getRedisConnectionOptions();
  if (!connection) return;

  posNotifyWorker = new Worker<PosNotifyJob, unknown, string>(
    POS_NOTIFY_QUEUE_NAME,
    async (job: Job<PosNotifyJob>) => {
      // Si lanza, BullMQ reintenta con espera exponencial.
      await deliverPosCompletion(job.data);
    },
    { connection, concurrency: 4 },
  );

  posNotifyWorker.on("completed", (job) => {
    console.log(`[worker][pos-notify] OK job=${job.id} ref=${job.data.linkReferencia}`);
  });
  posNotifyWorker.on("failed", (job, error) => {
    const final = job && job.attemptsMade >= (job.opts.attempts ?? 1);
    console.error(
      `[worker][pos-notify] ${final ? "AGOTADO (revisar manualmente)" : "FAIL"} job=${job?.id}:`,
      error.message,
    );
  });
  console.log("[worker][pos-notify] iniciado");
}

export async function stopPosNotifyWorker(): Promise<void> {
  if (!posNotifyWorker) return;
  await posNotifyWorker.close();
  posNotifyWorker = null;
}
