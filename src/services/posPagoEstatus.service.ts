import { prisma } from "../db/prismaClient";
import { LATE_PAYMENT_MARKER } from "./lateRefund.service";

/** Marca que deja el POS en link_pagos.failureReason al reemplazar un link por otro. */
export const LINK_REPLACED_MARKER = "LINK_REPLACED";

export type PosPagoViewState =
  | "paid"
  | "pending"
  | "failed"
  | "cancelled"
  | "expired"
  | "refunded"
  | "notfound";

/** Formato exacto de referencias generadas por el servidor: PREFIJO-<ms>-<hex aleatorio>. */
export const POS_PAGO_REF_PATTERN = /^(ORD|MPL)-\d{10,15}-[a-f0-9]{10,32}$/;

const METHOD_LABEL: Record<string, string> = {
  tarjeta_de_credito: "Tarjeta de crédito",
  tarjeta_de_debito: "Tarjeta de débito",
  transferencia_bancaria: "Transferencia bancaria",
  oxxo: "Efectivo en establecimiento",
  mercadopago: "Saldo en cuenta de Mercado Pago",
};

export type PosPagoView = {
  state: PosPagoViewState;
  referencia: string;
  folio: string | null;
  provider: "Mercado Pago" | "OpenPay" | null;
  monto: number | null;
  payMethodLabel: string | null;
  /** Detalle completo: tarjeta/marca/últimos 4, saldo, transferencia o efectivo. */
  payMethodDetail: string | null;
  paidAt: string | null;
  createdAt: string | null;
  expiredAt: string | null;
  /** Link para (re)intentar el pago; solo si aún tiene sentido. */
  payUrl: string | null;
  items: Array<{ name: string; quantity: number; price: number }>;
  /** Pago por tienda/transferencia: se acredita después, no al instante. */
  offlinePending: boolean;
  /** Milisegundos que le quedan al link (0 si ya venció); calculado en servidor. */
  remainingMs: number;
  /** Motivo (ya traducido) del último intento rechazado, si lo hubo. */
  failureReason: string | null;
  /** La tienda canceló la venta (link cancelado sin que el proveedor lo rechazara). */
  cancelledByStore: boolean;
  /** PCinBOX generó un link nuevo para la misma compra; este ya no es válido. */
  replaced: boolean;
  /** Pagó después de que la venta se canceló: ya reembolsado o en devolución manual. */
  lateCancel: "refunded" | "manual" | null;
};

function deriveState(row: {
  status: string | null;
  expiredAt: Date | null;
}): PosPagoViewState {
  switch (row.status) {
    case "paid":
      return "paid";
    case "refunded":
    case "charged_back":
      return "refunded";
    case "cancelled":
      return "cancelled";
    case "failed":
    case "rejected":
      return row.expiredAt && row.expiredAt.getTime() < Date.now()
        ? "expired"
        : "failed";
    case "expired":
      return "expired";
    default:
      if (row.expiredAt && row.expiredAt.getTime() < Date.now()) {
        return "expired";
      }
      return "pending";
  }
}

export async function getPosPagoView(
  referencia: string,
): Promise<PosPagoView | null> {
  if (!POS_PAGO_REF_PATTERN.test(referencia)) return null;

  const row = await prisma.link_pagos.findFirst({ where: { referencia } });
  if (!row) return null;

  let state = deriveState({
    status: row.status ?? null,
    expiredAt: row.expiredAt ?? null,
  });
  // Pago recibido con la venta ya cancelada (ver lateRefund.service).
  let lateCancel: "refunded" | "manual" | null = null;
  if (String(row.failureReason || "").includes(LATE_PAYMENT_MARKER)) {
    if (state === "refunded") lateCancel = "refunded";
    else if (state === "paid") {
      lateCancel = "manual";
      state = "cancelled"; // nunca mostrar "¡Pago recibido!" de una venta cancelada
    }
  }

  // description = "Pago POS <folio>" (si no hubo folio, trae la referencia).
  const folioRaw = String(row.description || "").match(/Pago POS\s+(\S+)/i)?.[1];
  const folio = folioRaw && folioRaw !== referencia ? folioRaw : null;
  const provider = row.linkMP
    ? "Mercado Pago"
    : row.linkOP
      ? "OpenPay"
      : null;
  const expiredByTime = Boolean(
    row.expiredAt && row.expiredAt.getTime() < Date.now(),
  );
  const retryable =
    !expiredByTime && (state === "pending" || state === "failed");
  const rawItems = Array.isArray(row.products) ? (row.products as any[]) : [];

  return {
    state,
    referencia,
    folio,
    provider,
    monto: row.monto != null ? Number(row.monto) : null,
    payMethodLabel: row.pay_method
      ? METHOD_LABEL[String(row.pay_method)] || null
      : null,
    payMethodDetail: row.payMethodDetail || null,
    paidAt:
      state === "paid" && row.updatedAt ? row.updatedAt.toISOString() : null,
    createdAt: row.createdAt ? row.createdAt.toISOString() : null,
    expiredAt: row.expiredAt ? row.expiredAt.toISOString() : null,
    payUrl: retryable ? row.linkMP || row.linkOP || null : null,
    items: rawItems.slice(0, 50).map((p) => ({
      name: String(p?.name ?? "Producto").slice(0, 200),
      quantity: Number(p?.quantity) || 1,
      price: Number(p?.price) || 0,
    })),
    failureReason:
      lateCancel || row.failureReason === LINK_REPLACED_MARKER
        ? null
        : row.failureReason || null,
    cancelledByStore:
      state === "cancelled" &&
      row.failureReason !== LINK_REPLACED_MARKER &&
      (lateCancel !== null || !row.failureReason),
    replaced: state === "cancelled" && row.failureReason === LINK_REPLACED_MARKER,
    lateCancel,
    remainingMs: row.expiredAt
      ? Math.max(0, row.expiredAt.getTime() - Date.now())
      : 0,
    offlinePending:
      state === "pending" &&
      (row.pay_method === "oxxo" || row.pay_method === "transferencia_bancaria"),
  };
}
