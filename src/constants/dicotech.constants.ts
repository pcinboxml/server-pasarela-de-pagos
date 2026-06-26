export { DICOTECH_PROVIDER_ID } from "@pcinbox/core";

/** Máximo de ítems por petición get-product / get-product-sheet (guía Zegucom). */
export const DICOTECH_GET_PRODUCT_BATCH_SIZE = 50;

/** Máximo de líneas por create-purchase (misma regla de lote que consultas). */
export const DICOTECH_CREATE_PURCHASE_MAX_ITEMS = 50;

/** Reintentos ante código 214 (rate limit). */
export const DICOTECH_RATE_LIMIT_MAX_RETRIES = 5;

/** Límites de tasa documentados (Jun 2026). */
export const DICOTECH_GET_PRODUCT_RATE_PER_MINUTE = 200;
export const DICOTECH_GET_PRODUCT_SHEET_RATE_PER_MINUTE = 30;
export const DICOTECH_CREATE_PURCHASE_RATE_PER_HOUR = 100;
export const DICOTECH_GET_PURCHASE_RATE_PER_MINUTE = 30;
export const DICOTECH_SET_TRACKING_RATE_PER_HOUR = 250;
export const DICOTECH_DEFAULT_RATE_PER_MINUTE = 60;

/** Soporte whitelist IP: contactoapidp@zegucom.com.mx */
export const DICOTECH_SUPPORT_EMAIL = "contactoapidp@zegucom.com.mx";
