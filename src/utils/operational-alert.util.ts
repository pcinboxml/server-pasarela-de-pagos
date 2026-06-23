import { sendOperationalEmail } from "../config/nodemailer";

export type OperationalAlertLevel = "error" | "warning";

export type OperationalAlertParams = {
  level: OperationalAlertLevel;
  context: string;
  message: string;
  details?: unknown;
  dedupeKey?: string;
};

const ALERT_COOLDOWN_MS = Number(
  process.env.OPERATIONAL_ALERT_COOLDOWN_MS || 5 * 60 * 1000,
);
const recentAlerts = new Map<string, number>();

function formatAlertDetails(details: unknown): string {
  if (details === undefined || details === null) {
    return "";
  }

  if (details instanceof Error) {
    return details.stack || details.message;
  }

  try {
    return JSON.stringify(
      details,
      (_key, value) => (typeof value === "bigint" ? value.toString() : value),
      2,
    );
  } catch {
    return String(details);
  }
}

function shouldSkipAlerts(): boolean {
  return process.env.OPERATIONAL_ALERTS_ENABLED === "false";
}

export async function notifyOperationalAlert(
  params: OperationalAlertParams,
): Promise<void> {
  if (shouldSkipAlerts()) {
    return;
  }

  const dedupeKey =
    params.dedupeKey ||
    `${params.level}:${params.context}:${params.message.slice(0, 160)}`;
  const now = Date.now();
  const lastSentAt = recentAlerts.get(dedupeKey);

  if (lastSentAt && now - lastSentAt < ALERT_COOLDOWN_MS) {
    return;
  }

  recentAlerts.set(dedupeKey, now);

  const serviceName =
    process.env.OPERATIONAL_ALERT_SERVICE_NAME ||
    process.env.npm_package_name ||
    "server-pasarela-de-pagos";

  const detailsText = formatAlertDetails(params.details);
  const text = [
    `Nivel: ${params.level}`,
    `Contexto: ${params.context}`,
    `Servicio: ${serviceName}`,
    `Fecha: ${new Date().toISOString()}`,
    "",
    params.message,
    detailsText ? `\nDetalles:\n${detailsText}` : "",
  ]
    .filter(Boolean)
    .join("\n");

  const subject = `[PCInbox ${params.level.toUpperCase()}][${params.context}] ${params.message.slice(0, 100)}`;

  try {
    await sendOperationalEmail({ subject, text });
  } catch (error) {
    console.error("[operational-alert] No se pudo enviar correo:", error);
  }
}

export function notifyOperationalAlertFireAndForget(
  params: OperationalAlertParams,
): void {
  void notifyOperationalAlert(params);
}
