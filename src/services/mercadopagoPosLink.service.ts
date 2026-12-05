import axios from "axios";
import crypto from "crypto";
import { schedulePosNotifyRetry, type PosNotifyJob } from "./posNotify.service";
import { computePosLinkExpiry } from "../constants/posLink.constants";
import {
  getPasarelaPublicBaseUrl,
  isMercadoPagoCompatibleBackUrl,
} from "../utils/mercadopago.helpers";
import { Payment, Preference } from "mercadopago";
import { prisma } from "../db/prismaClient";
import { sdkMp } from "../config/mercadopago";
import { resolveMercadoPagoWebhookUrl } from "./mercadopagoWebhook.service";
import { WebhookRetryableError } from "../utils/webhookRetry.util";
import { mercadoPagoApiErrorInfo, mercadoPagoFailureMessage } from "./paymentFailureMessages";
import { describeMercadoPagoPayment } from "./paymentMethodInfo";
import { refundDuplicatePayment, refundLatePayment } from "./lateRefund.service";
import { acquireLinkLock } from "../utils/linkLock.util";

/** Metadata que identifica un pago de MP como link de pago (POS / admin). */
export const MP_LINK_METADATA_KEY = "link_pago_ref";

export type MercadoPagoPosLinkInput = {
  name?: string | null;
  lastname?: string | null;
  email?: string | null;
  phone?: string | null;
  monto: number;
  referenciaPos?: string | null;
  products: Array<{
    idProduct?: number | string;
    name: string;
    price: number;
    quantity: number;
  }>;
};

function resolvePcinboxServerBase(): string {
  const configured = process.env.API_URL_PCINBOX_SERVER?.trim().replace(
    /\/$/,
    "",
  );
  if (configured) return configured;
  if (
    process.env.NODE_ENV === "local" ||
    !process.env.NODE_ENV ||
    process.env.NODE_ENV === "development"
  ) {
    return "http://localhost:8000/api/v1";
  }
  return "";
}

const round2 = (n: number) => Math.round(n * 100) / 100;

export const posStatusUrl = (referencia: string) =>
  `${getPasarelaPublicBaseUrl()}/api/v1/views/pos-pago/${referencia}`;

/** Página de pago embebido (Payment Brick) alojada en la pasarela. */
export const posPayPageUrl = (referencia: string) =>
  `${posStatusUrl(referencia)}/pagar`;

/** Con llave pública hay pago embebido; sin ella se usa Checkout Pro (redirección de MP). */
export const hasEmbeddedCheckout = () =>
  Boolean(process.env.MP_PUBLIC_KEY?.trim());

type LinkRow = {
  idLinkPago: number;
  referencia: string | null;
  monto: number | null;
  email: string | null;
  name: string | null;
  description: string | null;
  createdAt: Date | null;
  expiredAt: Date | null;
};

/** Preferencia de MP del link: solo crédito, débito y saldo en cuenta. */
export async function createLinkPreference(row: LinkRow, itemsText: string) {
  const referencia = String(row.referencia);
  const statusUrl = posStatusUrl(referencia);
  const folio =
    String(row.description || "").match(/Pago POS\s+(\S+)/i)?.[1] || "";
  return new Preference(sdkMp).create({
    body: {
      items: [
        {
          id: folio || referencia,
          title: `Compra PCinBOX ${folio && folio !== referencia ? folio : ""}`.trim(),
          description: itemsText.slice(0, 250) || "Venta en sucursal",
          quantity: 1,
          unit_price: round2(Number(row.monto)),
          currency_id: "MXN",
        },
      ],
      external_reference: referencia,
      metadata: {
        [MP_LINK_METADATA_KEY]: referencia,
        id_link_pago: Number(row.idLinkPago),
      },
      ...(row.email
        ? {
            payer: {
              email: row.email,
              ...(row.name ? { name: row.name } : {}),
            },
          }
        : {}),
      payment_methods: {
        installments: 1,
        default_installments: 1,
        excluded_payment_types: [
          { id: "ticket" }, // efectivo (OXXO, etc.)
          { id: "bank_transfer" }, // SPEI
          { id: "atm" },
          { id: "prepaid_card" },
          { id: "digital_currency" },
          { id: "digital_wallet" },
        ],
      },
      ...mpNotificationUrl(),
      ...(isMercadoPagoCompatibleBackUrl(statusUrl)
        ? {
            back_urls: {
              success: statusUrl,
              pending: statusUrl,
              failure: statusUrl,
            },
            auto_return: "approved" as const,
          }
        : {}),
      expires: true,
      ...(row.createdAt
        ? { expiration_date_from: row.createdAt.toISOString() }
        : {}),
      ...(row.expiredAt
        ? { expiration_date_to: row.expiredAt.toISOString() }
        : {}),
    },
  });
}

/**
 * Crea el link de pago MP del POS y lo guarda en `link_pagos` (linkMP).
 * Con MP_PUBLIC_KEY el link abre el pago embebido de la pasarela (redirección inmediata
 * al aprobarse); sin ella cae a Checkout Pro. El webhook identifica el pago por
 * `metadata.link_pago_ref`.
 */
export async function createMercadoPagoPosLink(
  input: MercadoPagoPosLinkInput,
) {
  const monto = round2(Number(input.monto));
  if (!Number.isFinite(monto) || monto <= 0) {
    throw new Error("El monto del link de pago no es válido.");
  }
  if (!Array.isArray(input.products) || input.products.length === 0) {
    throw new Error("Agrega al menos un producto al link de pago.");
  }

  // Sufijo aleatorio: la referencia identifica las páginas públicas del link.
  const referencia = `MPL-${Date.now()}-${crypto.randomBytes(12).toString("hex")}`;
  const createdAt = new Date();
  const expiresAt = computePosLinkExpiry(createdAt);
  const itemsText = input.products
    .map((p) => `${Number(p.quantity) || 1} x ${p.name}`)
    .join(", ");

  const row = await prisma.link_pagos.create({
    data: {
      monto,
      description: `Pago POS ${input.referenciaPos || referencia}`,
      email: input.email || null,
      name: input.name || null,
      lastname: input.lastname || null,
      phone: input.phone || null,
      referencia,
      status: "payment_pending",
      statusShip: "procesando",
      pay_method: "esperando",
      products: input.products as any,
      createdAt,
      expiredAt: expiresAt,
    },
  });

  try {
    let link: string;
    if (hasEmbeddedCheckout()) {
      link = posPayPageUrl(referencia);
    } else {
      const pref = await createLinkPreference(
        { ...(row as any), monto },
        itemsText,
      );
      link = String(
        process.env.MP_SANDBOX === "true"
          ? pref.sandbox_init_point || pref.init_point || ""
          : pref.init_point || "",
      ).trim();
      if (!link) throw new Error("Mercado Pago no devolvió un link de pago.");
    }

    await prisma.link_pagos.update({
      where: { idLinkPago: row.idLinkPago },
      data: { linkMP: link },
    });

    return {
      link,
      referencia,
      idLinkPago: Number(row.idLinkPago),
      expiredAt: expiresAt,
    };
  } catch (error) {
    await prisma.link_pagos
      .update({
        where: { idLinkPago: row.idLinkPago },
        data: { status: "failed" },
      })
      .catch(() => undefined);
    throw error;
  }
}

/**
 * Mercado Pago rechaza notification_url que no sea una URL pública https (p. ej. localhost).
 * En desarrollo se omite: el estado se confirma por consulta directa, no por webhook.
 */
function mpNotificationUrl(): { notification_url?: string } {
  const url = resolveMercadoPagoWebhookUrl();
  try {
    const u = new URL(url);
    const local = /^(localhost|127.|0.0.0.0|10.|192.168.|[::1])/i.test(u.hostname);
    if (u.protocol === "https:" && !local) return { notification_url: url };
  } catch {
    /* URL inválida: se omite */
  }
  return {};
}

export type EmbeddedPayResult = {
  ok: boolean;
  status?: string;
  message?: string;
  httpStatus: number;
  /** Solo fuera de producción: causa técnica para depurar. */
  debug?: string;
};

/**
 * Cobra el link con los datos tokenizados del Payment Brick.
 * El monto sale SIEMPRE de la BD (nunca del navegador). Con `binary_mode` el
 * resultado es aprobado o rechazado al instante, sin estados intermedios.
 */
export async function processEmbeddedLinkPayment(
  referencia: string,
  formData: any,
): Promise<EmbeddedPayResult> {
  const row = await prisma.link_pagos.findFirst({ where: { referencia } });
  if (!row || !row.linkMP) {
    return { ok: false, httpStatus: 404, message: "Link de pago no encontrado." };
  }
  if (row.status === "paid") return { ok: true, status: "approved", httpStatus: 200 };
  if (row.status === "cancelled" || row.status === "refunded") {
    return { ok: false, httpStatus: 409, message: "Este link ya no está disponible." };
  }
  if (row.expiredAt && row.expiredAt.getTime() < Date.now()) {
    return {
      ok: false,
      httpStatus: 410,
      message: "El link de pago venció. Solicita uno nuevo en sucursal.",
    };
  }

  const token = String(formData?.token || "");
  const paymentMethodId = String(formData?.payment_method_id || "");
  if (!token || !paymentMethodId) {
    return { ok: false, httpStatus: 400, message: "Datos de pago incompletos." };
  }

  // Un solo cobro a la vez por link (doble clic / dos pestañas).
  const release = await acquireLinkLock(`mp-pay:${referencia}`, 90);
  if (!release) {
    return {
      ok: false,
      httpStatus: 409,
      message: "Tu pago ya se está procesando. Espera unos segundos; no lo repitas.",
    };
  }
  try {
    // Con el candado tomado se vuelve a leer: otro cobro pudo haberlo pagado un instante antes.
    const again = await prisma.link_pagos.findFirst({ where: { referencia } });
    if (again?.status === "paid") return { ok: true, status: "approved", httpStatus: 200 };
    if (again?.status === "cancelled" || again?.status === "refunded") {
      return { ok: false, httpStatus: 409, message: "Este link ya no está disponible." };
    }
    return await chargeWithBrickData(row, referencia, formData, token, paymentMethodId);
  } finally {
    await release();
  }
}

async function chargeWithBrickData(
  row: any,
  referencia: string,
  formData: any,
  token: string,
  paymentMethodId: string,
): Promise<EmbeddedPayResult> {
  // Solo desarrollo: con credenciales de un usuario de prueba, MP exige un comprador de prueba.
  const testPayer =
    process.env.NODE_ENV !== "production"
      ? String(process.env.MP_TEST_PAYER_EMAIL || "").trim()
      : "";
  const payerEmail =
    testPayer || String(formData?.payer?.email || row.email || "").trim();
  if (!payerEmail) {
    return { ok: false, httpStatus: 400, message: "Ingresa un correo para el comprobante." };
  }

  try {
    const payment: any = await new Payment(sdkMp).create({
      body: {
        transaction_amount: round2(Number(row.monto)),
        token,
        description: String(row.description || "Compra PCinBOX").slice(0, 250),
        // Siempre en una sola exhibición (sin meses, con o sin intereses).
        installments: 1,
        payment_method_id: paymentMethodId,
        ...(formData?.issuer_id ? { issuer_id: Number(formData.issuer_id) } : {}),
        payer: {
          email: payerEmail,
          ...(formData?.payer?.identification?.number
            ? {
                identification: {
                  type: String(formData.payer.identification.type || "").slice(0, 20),
                  number: String(formData.payer.identification.number).slice(0, 30),
                },
              }
            : {}),
        },
        external_reference: referencia,
        metadata: {
          [MP_LINK_METADATA_KEY]: referencia,
          id_link_pago: Number(row.idLinkPago),
        },
        ...mpNotificationUrl(),
        binary_mode: true,
      },
      requestOptions: {
        idempotencyKey: crypto
          .createHash("sha256")
          .update(`${referencia}:${token}`)
          .digest("hex"),
      },
    });

    // Se registra ya (sin esperar el webhook) para que la pantalla de éxito salga completa.
    try {
      await handleMercadoPagoLinkPayment(payment, String(payment.id));
    } catch (error) {
      console.error("[mp-link] registro inmediato falló; lo reintentará el webhook", error);
    }

    if (payment.status === "approved") {
      return { ok: true, status: "approved", httpStatus: 200 };
    }
    return {
      ok: false,
      status: payment.status,
      httpStatus: 402,
      message: mercadoPagoFailureMessage(payment.status_detail),
    };
  } catch (error: any) {
    // El SDK de MP lanza objetos { message, status, cause:[{code,description}] }.
    const causes: any[] = Array.isArray(error?.cause) ? error.cause : [];
    const codes = causes.map((c) => String(c?.code ?? "")).filter(Boolean);
    console.error("[mp-link] error al cobrar", {
      referencia,
      message: error?.message,
      status: error?.status,
      error: error?.error,
      cause: causes,
    });
    const info = mercadoPagoApiErrorInfo(error);
    const httpStatus = info.httpStatus;
    const message = info.message;
    return {
      ok: false,
      httpStatus,
      message,
      ...(process.env.NODE_ENV !== "production"
        ? { debug: `${error?.message || ""} ${codes.join(",")}`.trim() }
        : {}),
    };
  }
}

type LinkStatus = "paid" | "payment_pending" | "rejected" | "cancelled" | "refunded" | "charged_back";

function mapMpStatusToLinkStatus(status?: string | null): LinkStatus | null {
  switch (status) {
    case "approved":
      return "paid";
    case "rejected":
      return "rejected";
    case "cancelled":
      return "cancelled";
    case "refunded":
      return "refunded";
    case "charged_back":
      return "charged_back";
    case "pending":
    case "in_process":
    case "authorized":
      return "payment_pending";
    default:
      return null;
  }
}

/**
 * Procesa un pago de MP cuyo metadata trae `link_pago_ref`.
 * Actualiza `link_pagos` y, si se aprobó, confirma la venta POS en pcinbox-server.
 */
export async function handleMercadoPagoLinkPayment(
  respPayment: any,
  paymentId: string,
): Promise<void> {
  const referencia = String(
    respPayment?.metadata?.[MP_LINK_METADATA_KEY] ||
      respPayment?.external_reference ||
      "",
  );
  if (!referencia) return;

  const link = await prisma.link_pagos.findFirst({ where: { referencia } });
  if (!link) {
    console.warn(`[mp-link] No hay link_pagos con referencia ${referencia}`);
    return;
  }

  const status = mapMpStatusToLinkStatus(respPayment?.status);
  if (!status) return;

  // Un pago ya cobrado no retrocede por eventos tardíos de otro intento.
  // (Un "paid" repetido sí continúa: reintenta avisar al POS, que es idempotente.)
  if (
    link.status === "paid" &&
    status !== "paid" &&
    status !== "refunded" &&
    status !== "charged_back"
  ) {
    return;
  }

  // Un pago ya reembolsado no vuelve a "pagado" por un evento repetido o tardío.
  if (
    (link.status === "refunded" || link.status === "charged_back") &&
    status === "paid"
  ) {
    return;
  }

  // Segundo pago aprobado distinto en un link ya pagado: se reembolsa el sobrante.
  if (
    status === "paid" &&
    link.status === "paid" &&
    link.transactionMP &&
    String(link.transactionMP) !== String(paymentId)
  ) {
    await refundDuplicatePayment("mercadopago", String(paymentId), referencia);
    return;
  }

  // Cómo pagó: solo cuando hay un pago real (aprobado o en proceso); un rechazo no cambia el método.
  const info =
    status === "paid" || status === "payment_pending"
      ? describeMercadoPagoPayment(respPayment)
      : null;

  await prisma.link_pagos.updateMany({
    where: { idLinkPago: link.idLinkPago },
    data: {
      status,
      ...(info
        ? { pay_method: info.payMethod, payMethodDetail: info.detail }
        : {}),
      transactionMP: paymentId,
      payment_plan: respPayment?.installments ?? null,
      failureReason:
        status === "rejected" || status === "cancelled"
          ? mercadoPagoFailureMessage(respPayment?.status_detail).slice(0, 500)
          : status === "paid"
            ? null
            : link.failureReason ?? null,
      updatedAt: new Date(),
    },
  });

  if (status !== "paid") return;

  const base = resolvePcinboxServerBase();
  const secret = process.env.POS_INTERNAL_SECRET?.trim();
  if (!base || !secret) {
    console.warn(
      "[mp-link] Falta API_URL_PCINBOX_SERVER o POS_INTERNAL_SECRET; no se auto-completa POS",
    );
    return;
  }

  const notifyJob: PosNotifyJob = {
    idLinkPago: Number(link.idLinkPago),
    linkReferencia: String(link.referencia),
    provider: "mercadopago",
    paymentId,
    paymentDetail: info?.detail ?? null,
  };
  const res = await axios
    .post(
    `${base}/pos/internal/completeByLink`,
    {
      idLinkPago: Number(link.idLinkPago),
      linkReferencia: link.referencia,
      provider: "mercadopago",
      paymentId,
      paymentDetail: info?.detail ?? null,
    },
    {
      headers: { "X-POS-Internal-Secret": secret },
      timeout: 20000,
      validateStatus: () => true,
    },
    )
    .catch(async (error) => {
      // Además de que MP reintente el webhook, el aviso queda en una cola propia de reintentos.
      await schedulePosNotifyRetry(notifyJob);
      throw new WebhookRetryableError("No se pudo notificar a pcinbox-server", {
        cause: error,
      });
    });
  if (res.status === 404) return; // link genérico, no es venta POS
  if (res.status === 409 && res.data?.code === "SALE_CANCELLED") {
    // La venta ya estaba cancelada: se devuelve el dinero al cliente.
    await refundLatePayment(link.referencia as string, "mercadopago", paymentId);
    return;
  }
  if (res.status === 409 && res.data?.code === "SALE_ALREADY_PAID") {
    // La venta ya se pagó con otro link (cambio de proveedor): este cobro se devuelve.
    await refundDuplicatePayment("mercadopago", paymentId, link.referencia as string);
    return;
  }
  if (res.status >= 200 && res.status < 300 && res.data?.ok) {
    console.log("[mp-link] POS completado:", res.data?.data?.folio);
    return;
  }
  // Error transitorio de pcinbox-server: MP reintenta el webhook.
  if (res.status >= 500) {
    await schedulePosNotifyRetry(notifyJob);
    throw new WebhookRetryableError(`pcinbox-server respondió ${res.status}`);
  }
  console.warn("[mp-link] Respuesta al completar POS:", res.status, res.data);
}
