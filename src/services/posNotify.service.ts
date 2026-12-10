import axios from "axios";
import { Queue } from "bullmq";
import { getRedisConnectionOptions, isQueueEnabled } from "../config/redis";
import {
  refundDuplicatePayment,
  refundLatePayment,
} from "./lateRefund.service";

/**
 * Aviso durable a pcinbox-server de que un link de pago POS se cobró.
 * Si pcinbox-server no responde justo cuando se aprueba el pago, el aviso se reintenta
 * (cola BullMQ con Redis; sin Redis, reintentos en memoria) hasta que se confirme.
 * El endpoint del POS es idempotente, así que repetir el aviso es seguro.
 */

export const POS_NOTIFY_QUEUE_NAME = "pos-link-notify";

export type PosNotifyJob = {
  idLinkPago: number;
  linkReferencia: string;
  provider: "mercadopago" | "openpay";
  /** Id del cobro en el proveedor (para poder reembolsar si hace falta). */
  paymentId: string;
  paymentDetail: string | null;
  /** Por omisión es el aviso de pago; "chargeback"/"dispute" avisan de un contracargo o disputa. */
  kind?: "chargeback" | "dispute";
};

/** Error reintentable: pcinbox-server no respondió o falló (5xx). */
export class PosNotifyRetry extends Error {}

function resolvePcinboxServerBase(): string {
  const configured = process.env.API_URL_PCINBOX_SERVER?.trim().replace(
    /\/$/,
    "",
  );
  // Las rutas del POS cuelgan de /api/v1: si la variable viene solo con el dominio, se completa.
  if (configured) return /\/api\/v\d+$/i.test(configured) ? configured : `${configured}/api/v1`;
  if (
    process.env.NODE_ENV === "local" ||
    !process.env.NODE_ENV ||
    process.env.NODE_ENV === "development"
  ) {
    return "http://localhost:8000/api/v1";
  }
  return "";
}

/** Hace el aviso una vez. Lanza PosNotifyRetry si conviene reintentar. */
export async function deliverPosCompletion(job: PosNotifyJob): Promise<void> {
  const base = resolvePcinboxServerBase();
  const secret = process.env.POS_INTERNAL_SECRET?.trim();
  if (!base || !secret) {
    console.warn(
      "[pos-notify] Falta API_URL_PCINBOX_SERVER o POS_INTERNAL_SECRET; no se avisa al POS",
    );
    return;
  }

  // Contracargo / disputa: el POS lo registra y lo marca en la venta (idempotente por pago).
  if (job.kind) {
    let r;
    try {
      r = await axios.post(
        `${base}/pos/internal/chargeback`,
        {
          idLinkPago: job.idLinkPago,
          linkReferencia: job.linkReferencia,
          provider: job.provider,
          paymentId: job.paymentId,
          kind: job.kind,
        },
        {
          headers: { "X-POS-Internal-Secret": secret },
          timeout: 20000,
          validateStatus: () => true,
        },
      );
    } catch {
      throw new PosNotifyRetry("No se pudo conectar con pcinbox-server");
    }
    if (r.status >= 500) throw new PosNotifyRetry(`pcinbox-server respondió ${r.status}`);
    if (r.status >= 400 && r.status !== 404) {
      console.error("[pos-notify] contracargo no aceptado por el POS", r.status, job.linkReferencia);
    } else {
      console.warn(`[pos-notify] ${job.kind} registrado en el POS`, job.linkReferencia);
    }
    return;
  }

  let res;
  try {
    res = await axios.post(
      `${base}/pos/internal/completeByLink`,
      {
        idLinkPago: job.idLinkPago,
        linkReferencia: job.linkReferencia,
        provider: job.provider,
        paymentId: job.paymentId,
        paymentDetail: job.paymentDetail,
      },
      {
        headers: { "X-POS-Internal-Secret": secret },
        timeout: 20000,
        validateStatus: () => true,
      },
    );
  } catch {
    throw new PosNotifyRetry("No se pudo conectar con pcinbox-server");
  }

  if (res.status === 404) return; // link genérico, no es venta POS
  if (res.status === 409 && res.data?.code === "SALE_CANCELLED") {
    await refundLatePayment(job.linkReferencia, job.provider, job.paymentId);
    return;
  }
  if (res.status === 409 && res.data?.code === "SALE_ALREADY_PAID") {
    await refundDuplicatePayment(job.provider, job.paymentId, job.linkReferencia);
    return;
  }
  if (res.status >= 200 && res.status < 300 && res.data?.ok) {
    console.log("[pos-notify] POS completado:", res.data?.data?.folio);
    return;
  }
  if (res.status >= 500) {
    throw new PosNotifyRetry(`pcinbox-server respondió ${res.status}`);
  }
  // 4xx (secreto mal configurado, datos inválidos): reintentar no ayuda.
  console.error(
    "[pos-notify] Respuesta no reintentable al completar POS:",
    res.status,
    job.linkReferencia,
  );
}

let notifyQueue: Queue<PosNotifyJob, unknown, string> | null = null;

export function getPosNotifyQueue(): Queue<PosNotifyJob, unknown, string> | null {
  if (!isQueueEnabled()) return null;
  const connection = getRedisConnectionOptions();
  if (!connection) return null;
  if (!notifyQueue) {
    notifyQueue = new Queue<PosNotifyJob, unknown, string>(POS_NOTIFY_QUEUE_NAME, {
      connection,
      defaultJobOptions: {
        // 15 s, 30 s, 1 min, 2 min… (~1 h en total): cubre una caída o reinicio de pcinbox-server.
        attempts: 10,
        backoff: { type: "exponential", delay: 15_000 },
        removeOnComplete: 200,
        removeOnFail: 1000,
      },
    });
  }
  return notifyQueue;
}

const MEMORY_RETRY_DELAYS_MS = [30_000, 120_000, 600_000, 1_800_000];

/** Programa el reintento del aviso: en la cola si hay Redis; si no, en memoria. */
export async function schedulePosNotifyRetry(job: PosNotifyJob): Promise<void> {
  const queue = getPosNotifyQueue();
  if (queue) {
    try {
      await queue.add("notify", job, {
        // BullMQ: el jobId no puede contener ":"
        jobId: `pos-notify-${job.kind || "pay"}-${job.linkReferencia}-${job.paymentId}`.replace(
          /[^A-Za-z0-9_-]/g,
          "_",
        ),
      });
      console.log("[pos-notify] aviso al POS en cola de reintentos", job.linkReferencia);
      return;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (/exist/i.test(message)) return; // ya estaba en cola
      console.error("[pos-notify] no se pudo encolar; se reintentará en memoria", message);
    }
  }

  const attempt = (i: number) => {
    if (i >= MEMORY_RETRY_DELAYS_MS.length) {
      console.error(
        "[pos-notify] REVISAR MANUALMENTE: no se pudo avisar al POS del pago",
        job.linkReferencia,
        job.paymentId,
      );
      return;
    }
    const timer = setTimeout(async () => {
      try {
        await deliverPosCompletion(job);
      } catch {
        attempt(i + 1);
      }
    }, MEMORY_RETRY_DELAYS_MS[i]);
    timer.unref?.();
  };
  attempt(0);
}

/** Avisa al POS de un contracargo/disputa; si falla, se reintenta (cola o memoria). */
export async function notifyPosDispute(
  job: Omit<PosNotifyJob, "paymentDetail"> & { kind: "chargeback" | "dispute" },
): Promise<void> {
  const full: PosNotifyJob = { ...job, paymentDetail: null };
  try {
    await deliverPosCompletion(full);
  } catch {
    await schedulePosNotifyRetry(full);
  }
}
