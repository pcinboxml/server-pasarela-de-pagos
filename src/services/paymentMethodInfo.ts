/**
 * Describe CÓMO pagó el cliente según lo que reporta cada proveedor.
 * `payMethod` es el valor del enum `link_pagos.pay_method`; `detail` es el texto completo.
 */
export type PaymentMethodInfo = {
  payMethod:
    | "tarjeta_de_credito"
    | "tarjeta_de_debito"
    | "transferencia_bancaria"
    | "oxxo"
    | "mercadopago"
    | "esperando";
  detail: string | null;
};

const BRANDS: Record<string, string> = {
  visa: "Visa",
  debvisa: "Visa",
  master: "Mastercard",
  mastercard: "Mastercard",
  debmaster: "Mastercard",
  amex: "American Express",
  american_express: "American Express",
  carnet: "Carnet",
  elo: "Elo",
  hipercard: "Hipercard",
};

function brandName(id?: string | null): string | null {
  if (!id) return null;
  const key = String(id).toLowerCase();
  return BRANDS[key] || key.charAt(0).toUpperCase() + key.slice(1);
}

function last4(value: unknown): string | null {
  const digits = String(value ?? "").replace(/\D/g, "");
  return digits.length >= 4 ? digits.slice(-4) : null;
}

/** Mercado Pago: tarjeta de crédito, débito o saldo en cuenta. */
export function describeMercadoPagoPayment(payment: any): PaymentMethodInfo {
  const type = String(payment?.payment_type_id || "");
  const methodId = String(payment?.payment_method_id || "");

  if (type === "account_money" || methodId === "account_money") {
    return {
      payMethod: "mercadopago",
      detail: "Saldo en cuenta de Mercado Pago",
    };
  }
  if (type === "credit_card" || type === "debit_card") {
    const brand = brandName(methodId);
    const digits = last4(payment?.card?.last_four_digits);
    const installments = Number(payment?.installments) || 1;
    const parts = [
      type === "credit_card" ? "Tarjeta de crédito" : "Tarjeta de débito",
      [brand, digits ? `•••• ${digits}` : null].filter(Boolean).join(" "),
      type === "credit_card" && installments > 1
        ? `${installments} pagos`
        : null,
    ].filter(Boolean);
    return {
      payMethod: type === "credit_card" ? "tarjeta_de_credito" : "tarjeta_de_debito",
      detail: parts.join(" · "),
    };
  }
  if (methodId === "consumer_credits") {
    return { payMethod: "mercadopago", detail: "Mercado Crédito" };
  }
  return { payMethod: "mercadopago", detail: "Mercado Pago" };
}

/**
 * OpenPay: tarjeta crédito/débito, transferencia o efectivo en establecimiento.
 * OpenPay NO informa en qué tienda se pagó el efectivo (la referencia sirve en varias);
 * solo se puede indicar que fue en establecimiento.
 */
export function describeOpenPayCharge(tx: any): PaymentMethodInfo {
  if (tx?.card) {
    const credit = String(tx.card.type || "").toLowerCase() !== "debit";
    const brand = brandName(tx.card.brand);
    const digits = last4(tx.card.card_number);
    const bank = tx.card.bank_name ? String(tx.card.bank_name) : null;
    const parts = [
      credit ? "Tarjeta de crédito" : "Tarjeta de débito",
      [brand, digits ? `•••• ${digits}` : null].filter(Boolean).join(" "),
      bank,
    ].filter(Boolean);
    return {
      payMethod: credit ? "tarjeta_de_credito" : "tarjeta_de_debito",
      detail: parts.join(" · "),
    };
  }

  const pmType = String(tx?.payment_method?.type || "");
  if (pmType === "store") {
    return {
      payMethod: "oxxo",
      detail: "Efectivo en establecimiento (tienda no informada por OpenPay)",
    };
  }
  if (pmType === "bank_account" || pmType === "bank_transfer") {
    const bank = tx?.payment_method?.bank || tx?.bank_name || null;
    return {
      payMethod: "transferencia_bancaria",
      detail: ["Transferencia bancaria (SPEI)", bank ? String(bank) : null]
        .filter(Boolean)
        .join(" · "),
    };
  }
  return { payMethod: "esperando", detail: null };
}
