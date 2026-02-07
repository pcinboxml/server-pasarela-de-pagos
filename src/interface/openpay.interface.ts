// src/types/openpay.ts

// --- Interfaces para Objetos Base de OpenPay ---

/**
 * Interfaz para el objeto de tarjeta que viene en un cargo o suscripción.
 * Nota: Puede ser opcional si el pago no es con tarjeta.
 */
export interface OpenPayCard {
  id: string;
  type: "debit" | "credit";
  brand: "visa" | "mastercard" | "amex" | "carnet";
  address: any | null; // Generalmente null
  card_number: string; // Ej: "411111XXXXXX1111"
  holder_name: string;
  expiration_year: string;
  expiration_month: string;
  allows_charges: boolean;
  allows_payouts: boolean;
  creation_date: string; // ISO 8601
  bank_name: string;
  bank_code: string;
}

/**
 * Interfaz para un Cargo (Charge).
 * Esta es la estructura más completa. Para otros métodos (tienda, banco),
 * algunos campos como 'authorization' o 'card' pueden no venir.
 */
export interface OpenPayCharge {
  id: string;
  amount: number;
  authorization: string | null; // Nulo para pagos en tienda/transferencia
  method: "card" | "store" | "bank_account" | "bank_transfer";
  operation_type: "in" | "out";
  transaction_type: "charge" | "payout" | "transfer";
  status:
    | "completed"
    | "in_progress"
    | "failed"
    | "refunded"
    | "cancelled"
    | "pending";
  conciliated: boolean;
  creation_date: string; // ISO 8601
  operation_date: string; // ISO 8601
  description: string;
  error_message: string | null;
  order_id: string | null;
  customer_id: string;
  card?: OpenPayCard; // Opcional, solo si method es 'card'
  // Campos específicos para pago en tienda
  payment_method?: {
    type: "card" | "store" | "bank_account" | "bank_transfer";
    reference?: string; // Número de referencia para pagar en OXXO, 7Eleven, etc.
    barcode_url?: string; // URL del código de barras
    expires_at?: string; // Fecha de vencimiento del pago
    clabe?: string; // CLABE a la que hacer la transferencia
    bank_name?: string;
    bank_code?: string;
  };
  // Campos específicos para transferencia SPEI
}

/**
 * Interfaz para un Cliente (Customer).
 */
export interface OpenPayCustomer {
  id: string;
  creation_date: string; // ISO 8601
  name: string;
  email: string;
  phone_number: string;
  status: "active" | "deleted";
  balance: number;
  clabe: string | null;
  address: any | null;
  last_payment_date: string | null;
  offline_recurring: boolean;
}

/**
 * Interfaz para una Suscripción (Subscription).
 */
export interface OpenPaySubscription {
  id: string;
  creation_date: string; // ISO 8601
  status: "active" | "cancelled" | "past_due" | "paused" | "expired";
  cancel_at_period_end: boolean;
  current_period_number: number;
  period_end_date: string; // ISO 8601
  trial_end_date: string | null;
  plan_id: string;
  customer_id: string;
  card: OpenPayCard;
}

/**
 * Interfaz para un Plan (Plan).
 */
export interface OpenPayPlan {
  id: string;
  creation_date: string; // ISO 8601
  name: string;
  status: "active" | "deleted";
  amount: number;
  currency: "MXN" | "USD";
  repeat_every: number; // Ej: 1
  repeat_unit: "week" | "month" | "year";
  trial_days: number;
  expiry_count: number | null;
}

// --- Interfaz Base del Webhook y Unión Discriminada ---

/**
 * Campos base que vienen en TODOS los eventos del webhook.
 */
interface BaseWebhookEvent {
  type: string;
  event_date: string; // ISO 8601
}

/**
 * Tipos de evento específicos, combinando la base con el objeto correspondiente.
 * El campo 'type' es el "discriminador".
 */
type ChargeSucceededEvent = BaseWebhookEvent & {
  type: "charge.succeeded";
} & OpenPayCharge;
type ChargeFailedEvent = BaseWebhookEvent & {
  type: "charge.failed";
} & OpenPayCharge;
type ChargePendingEvent = BaseWebhookEvent & {
  type: "charge.pending";
} & OpenPayCharge; // Para tienda/transferencia
type ChargeCancelledEvent = BaseWebhookEvent & {
  type: "charge.cancelled";
} & OpenPayCharge;
type ChargeRefundedEvent = BaseWebhookEvent & {
  type: "charge.refunded";
} & OpenPayCharge;
type ChargeVerificationSuccessEvent = BaseWebhookEvent & {
  type: "charge.verification.successful";
} & OpenPayCharge;

type CustomerCreatedEvent = BaseWebhookEvent & {
  type: "customer.created";
} & OpenPayCustomer;
type CustomerUpdatedEvent = BaseWebhookEvent & {
  type: "customer.updated";
} & OpenPayCustomer;
type CustomerDeletedEvent = BaseWebhookEvent & { type: "customer.deleted" } & {
  id: string;
  object: "customer";
}; // Al borrar, solo envía el ID

type SubscriptionCreatedEvent = BaseWebhookEvent & {
  type: "subscription.created";
} & OpenPaySubscription;
type SubscriptionPaidEvent = BaseWebhookEvent & {
  type: "subscription.paid";
} & OpenPaySubscription;
type SubscriptionFailedEvent = BaseWebhookEvent & {
  type: "subscription.failed";
} & OpenPaySubscription;
type SubscriptionCancelledEvent = BaseWebhookEvent & {
  type: "subscription.cancelled";
} & OpenPaySubscription;
type SubscriptionExpiredEvent = BaseWebhookEvent & {
  type: "subscription.expired";
} & OpenPaySubscription;

type PlanCreatedEvent = BaseWebhookEvent & {
  type: "plan.created";
} & OpenPayPlan;
type PlanUpdatedEvent = BaseWebhookEvent & {
  type: "plan.updated";
} & OpenPayPlan;
type PlanDeletedEvent = BaseWebhookEvent & { type: "plan.deleted" } & {
  id: string;
  object: "plan";
};

type PayoutCreatedEvent = BaseWebhookEvent & {
  type: "payout.created";
} & OpenPayCharge; // Los payouts usan la estructura de charge
type PayoutSucceededEvent = BaseWebhookEvent & {
  type: "payout.succeeded";
} & OpenPayCharge;
type PayoutFailedEvent = BaseWebhookEvent & {
  type: "payout.failed";
} & OpenPayCharge;

type TransferSucceededEvent = BaseWebhookEvent & {
  type: "transfer.succeeded";
} & OpenPayCharge; // Las transferencias usan la estructura de charge
type TransferFailedEvent = BaseWebhookEvent & {
  type: "transfer.failed";
} & OpenPayCharge;

/**
 * ¡LA INTERFAZ PRINCIPAL!
 * Esta es la unión de todos los posibles eventos del webhook.
 * Al usar esta, TypeScript podrá inferir el tipo correcto dentro de un `switch` o `if`.
 */
export type OpenPayWebhookEvent =
  | ChargeSucceededEvent
  | ChargeFailedEvent
  | ChargePendingEvent
  | ChargeCancelledEvent
  | ChargeRefundedEvent
  | ChargeVerificationSuccessEvent
  | CustomerCreatedEvent
  | CustomerUpdatedEvent
  | CustomerDeletedEvent
  | SubscriptionCreatedEvent
  | SubscriptionPaidEvent
  | SubscriptionFailedEvent
  | SubscriptionCancelledEvent
  | SubscriptionExpiredEvent
  | PlanCreatedEvent
  | PlanUpdatedEvent
  | PlanDeletedEvent
  | PayoutCreatedEvent
  | PayoutSucceededEvent
  | PayoutFailedEvent
  | TransferSucceededEvent
  | TransferFailedEvent;
