/**
 * Mensajes claros para el cliente según el motivo de rechazo que devuelve cada proveedor.
 * El proveedor decide el rechazo; aquí solo se traduce a texto entendible.
 */

const MP_MESSAGES: Record<string, string> = {
  cc_rejected_insufficient_amount:
    "Tu tarjeta no tiene fondos suficientes para este pago. Intenta con otra tarjeta.",
  cc_rejected_bad_filled_card_number:
    "El número de tarjeta es incorrecto. Revísalo e inténtalo de nuevo.",
  cc_rejected_bad_filled_date:
    "La fecha de vencimiento es incorrecta. Revísala e inténtalo de nuevo.",
  cc_rejected_bad_filled_security_code:
    "El código de seguridad (CVV) es incorrecto. Revísalo e inténtalo de nuevo.",
  cc_rejected_bad_filled_other:
    "Algún dato de la tarjeta es incorrecto. Revisa la información e inténtalo de nuevo.",
  cc_rejected_call_for_authorize:
    "Tu banco necesita que autorices este pago. Llama al número que aparece en tu tarjeta y vuelve a intentarlo.",
  cc_rejected_card_disabled:
    "Tu tarjeta está inactiva o bloqueada. Actívala con tu banco o usa otra.",
  cc_rejected_card_error:
    "No pudimos procesar tu tarjeta. Intenta de nuevo o usa otra.",
  cc_rejected_blacklist:
    "Esta tarjeta no puede usarse para este pago (reportada o restringida). Contacta a tu banco o usa otra tarjeta.",
  cc_rejected_duplicated_payment:
    "Ya realizaste un pago igual hace unos momentos. Revisa si ya se aplicó antes de intentar otra vez.",
  cc_rejected_high_risk:
    "Por seguridad no pudimos aprobar este pago. Intenta con otra tarjeta o método de pago.",
  cc_rejected_max_attempts:
    "Alcanzaste el máximo de intentos con esta tarjeta. Usa otra tarjeta o espera unos minutos.",
  cc_rejected_invalid_installments:
    "Esta tarjeta no admite el plazo seleccionado. Elige otra opción de pago.",
  cc_rejected_other_reason:
    "Tu banco rechazó el pago sin dar más detalle. Contacta a tu banco o usa otra tarjeta.",
  cc_rejected_rejected_by_bank:
    "Tu banco rechazó la operación. Contacta a tu banco o usa otra tarjeta.",
  cc_rejected_rejected_by_regulations:
    "El pago fue rechazado por regulaciones. Intenta con otra tarjeta.",
  cc_rejected_insufficient_data:
    "Faltan datos para aprobar el pago. Completa la información de tu tarjeta.",
  rejected_insufficient_data:
    "Faltan datos para aprobar el pago. Completa la información e inténtalo de nuevo.",
  rejected_by_bank:
    "Tu banco rechazó la operación. Contacta a tu banco o usa otro método.",
  rejected_high_risk:
    "Por seguridad no pudimos aprobar este pago. Intenta con otro método de pago.",
  rejected_other_reason:
    "El pago fue rechazado. Intenta con otro método de pago.",
  insufficient_amount:
    "Tu saldo en Mercado Pago no es suficiente. Recarga saldo o usa otra tarjeta.",
  expired: "El pago venció antes de completarse. Solicita un nuevo link.",
  by_collector: "El pago fue cancelado por el comercio.",
  by_payer: "Cancelaste el pago.",
};

/** Códigos de error de tarjeta de OpenPay (`error_code`). */
const OPENPAY_MESSAGES: Record<string, string> = {
  "2004": "El número de tarjeta es incorrecto. Revísalo e inténtalo de nuevo.",
  "2005": "La fecha de vencimiento es incorrecta. Revísala e inténtalo de nuevo.",
  "2006": "Falta el código de seguridad (CVV) de la tarjeta.",
  "2007": "Esta tarjeta no es válida para pagos reales.",
  "3001": "Tu tarjeta fue rechazada. Contacta a tu banco o usa otra.",
  "3002": "Tu tarjeta está vencida. Usa otra tarjeta.",
  "3003": "Tu tarjeta no tiene fondos suficientes. Intenta con otra tarjeta.",
  "3004": "Esta tarjeta fue reportada como robada. Contacta a tu banco.",
  "3005": "Por seguridad el pago fue rechazado. Intenta con otra tarjeta o método.",
  "3006": "Tu tarjeta no permite esta operación. Usa otra tarjeta.",
  "3009": "Esta tarjeta fue reportada como perdida. Contacta a tu banco.",
  "3010": "Tu banco restringió esta tarjeta. Contacta a tu banco o usa otra.",
  "3011": "Tu banco retuvo la tarjeta. Contáctalo para aclararlo.",
  "3012": "Tu banco necesita autorizar este pago. Llama al número de tu tarjeta e inténtalo de nuevo.",
};

const GENERIC =
  "No se pudo completar el pago. Intenta con otra tarjeta o método de pago.";

export function mercadoPagoFailureMessage(statusDetail?: string | null): string {
  return (statusDetail && MP_MESSAGES[statusDetail]) || GENERIC;
}

export function openPayFailureMessage(
  errorCode?: string | number | null,
  fallback?: string | null,
): string {
  const byCode = errorCode != null ? OPENPAY_MESSAGES[String(errorCode)] : undefined;
  return byCode || (fallback ? String(fallback).slice(0, 300) : GENERIC);
}

export type MpApiErrorInfo = { message: string; httpStatus: number; code: string };

/**
 * Errores de la API de Mercado Pago al crear el cobro (no rechazos del banco):
 * se traducen a mensajes concretos y accionables para el cliente, con un código de soporte.
 */
export function mercadoPagoApiErrorInfo(error: any): MpApiErrorInfo {
  const causes: any[] = Array.isArray(error?.cause) ? error.cause : [];
  const codes = causes.map((c) => String(c?.code ?? "")).filter(Boolean);
  const text = [
    error?.message,
    error?.error,
    ...causes.map((c) => c?.description),
  ]
    .filter(Boolean)
    .join(" | ")
    .toLowerCase();
  const code = codes[0] || String(error?.status || "") || "";
  const tag = code ? ` (código MP-${code})` : "";
  const has = (...c: string[]) => c.some((x) => codes.includes(x));

  if (has("7") || /live credentials/.test(text)) {
    return {
      httpStatus: 402,
      code,
      message:
        "Mercado Pago no permitió cobrar con tarjeta en este comercio en este momento. Prueba pagando con tu saldo de Mercado Pago o avísanos para ayudarte" +
        tag +
        ".",
    };
  }
  if (has("2034") || /invalid users involved/.test(text)) {
    return {
      httpStatus: 402,
      code,
      message:
        "No es posible pagar con la misma cuenta de Mercado Pago que recibe el cobro. Usa otra tarjeta o cuenta" +
        tag +
        ".",
    };
  }
  if (has("2006", "2062", "3034") || /card.?token/.test(text)) {
    return {
      httpStatus: 400,
      code,
      message:
        "Los datos de la tarjeta expiraron o no son válidos. Vuelve a escribirlos e intenta de nuevo" +
        tag +
        ".",
    };
  }
  if (/payer\.email|email/.test(text) && /invalid|valid|format/.test(text)) {
    return {
      httpStatus: 400,
      code,
      message: "El correo capturado no es válido. Revísalo e intenta de nuevo" + tag + ".",
    };
  }
  if (/identification|document/.test(text)) {
    return {
      httpStatus: 400,
      code,
      message:
        "El documento de identificación no es válido. Revísalo e intenta de nuevo" + tag + ".",
    };
  }
  if (/installments|payment_method_id|issuer/.test(text)) {
    return {
      httpStatus: 400,
      code,
      message:
        "La tarjeta o el número de pagos elegido no es válido. Elige otra opción e intenta de nuevo" +
        tag +
        ".",
    };
  }
  if (error?.status === 401 || error?.status === 403) {
    return {
      httpStatus: 502,
      code,
      message:
        "No pudimos comunicarnos con Mercado Pago por un problema de configuración del comercio. Avísanos para ayudarte" +
        tag +
        ".",
    };
  }
  if (error?.status === 400) {
    return {
      httpStatus: 400,
      code,
      message:
        "Mercado Pago no aceptó los datos del pago. Revisa la tarjeta e intenta con otra o con tu saldo" +
        tag +
        ".",
    };
  }
  return {
    httpStatus: 502,
    code,
    message:
      "Mercado Pago no respondió a tiempo, pero tu dinero no se cobró. Espera unos segundos e intenta de nuevo" +
      tag +
      ".",
  };
}
