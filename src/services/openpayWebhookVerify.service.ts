import ApiOpenPay from "../config/openpay";

export type OpenPayWebhookVerification =
  | { ok: true; transaction: any }
  | { ok: false; status: number; reason: string };

/**
 * OpenPay no firma sus webhooks: el body puede ser falsificado por cualquiera.
 * Por eso nunca se confía en él: se consulta el cargo directamente a la API de
 * OpenPay (con la llave privada) y se procesa SOLO lo que OpenPay confirma.
 *
 * - El cargo debe existir y su order_id debe coincidir con el del evento.
 * - `charge.succeeded` exige además status "completed" y monto coincidente.
 * - Eventos de fallo/cancelación no se aceptan si el cargo figura como completado.
 * - Si OpenPay no responde se devuelve 503 para que reintente (no se procesa nada).
 */
export async function verifyOpenPayWebhookEvent(
  event: any,
): Promise<OpenPayWebhookVerification> {
  const tx = event?.transaction;
  const chargeId = String(tx?.id ?? "").trim();
  // Solo ids alfanuméricos: evita manipular la ruta de la consulta.
  if (!/^[A-Za-z0-9_-]{6,64}$/.test(chargeId)) {
    return { ok: false, status: 400, reason: "id de cargo inválido" };
  }

  const merchantId = process.env.MERCHANT_ID_OPENPAY?.trim();
  if (!merchantId || !process.env.PRIVATE_KEY_OPENPAY?.trim()) {
    return { ok: false, status: 503, reason: "OpenPay no configurado" };
  }

  let charge: any;
  try {
    const resp = await ApiOpenPay.get(
      `/${encodeURIComponent(merchantId)}/charges/${encodeURIComponent(chargeId)}`,
    );
    charge = resp.data;
  } catch (error: any) {
    const status = error?.response?.status;
    if (status === 404 || status === 400 || status === 401 || status === 403) {
      return { ok: false, status: 403, reason: "cargo no existe en OpenPay" };
    }
    return { ok: false, status: 503, reason: "no se pudo consultar OpenPay" };
  }

  if (!charge || String(charge.id ?? "") !== chargeId) {
    return { ok: false, status: 403, reason: "respuesta de OpenPay inconsistente" };
  }

  if (String(charge.order_id ?? "") !== String(tx?.order_id ?? "")) {
    return { ok: false, status: 403, reason: "order_id no coincide" };
  }

  const type = String(event?.type ?? "");
  const status = String(charge.status ?? "").toLowerCase();

  if (type === "charge.succeeded") {
    if (status !== "completed") {
      return { ok: false, status: 403, reason: "el cargo no está completado" };
    }
    const claimed = Number(tx?.amount);
    const real = Number(charge.amount);
    if (!Number.isFinite(real) || !Number.isFinite(claimed) || Math.abs(real - claimed) > 0.009) {
      return { ok: false, status: 403, reason: "monto no coincide" };
    }
  } else if (
    (type === "charge.failed" ||
      type === "charge.rejected" ||
      type === "charge.cancelled") &&
    status === "completed"
  ) {
    return { ok: false, status: 403, reason: "evento contradice el estado real" };
  }

  // Desde aquí se usan los datos que confirmó OpenPay, no los del body recibido.
  return { ok: true, transaction: { ...tx, ...charge } };
}
