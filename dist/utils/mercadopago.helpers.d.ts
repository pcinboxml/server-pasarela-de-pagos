type MercadoPagoPreferenceUrls = {
    init_point?: string | null;
    sandbox_init_point?: string | null;
};
/**
 * Checkout Pro (Mercado Pago):
 * - Válido: APP_USR-... del vendedor de prueba (pestaña Producción en Tu integración).
 * - Obsoleto para Checkout Pro: prefijo TEST- (credenciales antiguas de la pestaña Test).
 *
 * MP_ACCESS_TOKEN acepta APP_USR de prueba o de producción real.
 * MP_TEST_ACCESS_TOKEN es opcional (alias cuando MP_CHECKOUT_TEST=true).
 */
export declare function isMercadoPagoSandbox(): boolean;
export declare function getMercadoPagoAccessToken(): string;
export declare function hasMercadoPagoAccessToken(): boolean;
export declare function getMercadoPagoCredentialKind(): string;
/** Prefijo TEST- (credenciales antiguas). APP_USR- también es válido en Mercado de pruebas. */
export declare function isMercadoPagoLegacyTestAccessToken(token?: string): boolean;
/** @deprecated Usar isMercadoPagoLegacyTestAccessToken */
export declare function isMercadoPagoTestAccessToken(token?: string): boolean;
/**
 * Checkout con usuarios/tarjetas de prueba.
 * En local se activa automáticamente si hay token; en prod solo con MP_CHECKOUT_TEST=true.
 */
export declare function isMercadoPagoCheckoutTestMode(): boolean;
export declare function assertMercadoPagoProductionCredentials(): void;
export declare function shouldUseMercadoPagoSandboxCheckoutUrl(): boolean;
export declare function resolveMercadoPagoCheckoutUrl(preference: MercadoPagoPreferenceUrls): string;
export declare function getAppClientBaseUrl(): string;
export declare function getPasarelaPublicBaseUrl(): string;
/** Mercado Pago exige HTTPS y rechaza localhost/127.0.0.1 con auto_return. */
export declare function isMercadoPagoCompatibleBackUrl(url: string): boolean;
/**
 * Webhook: en local usar ngrok (MP_WEBHOOK_URL).
 * En prod usar la URL pública de la pasarela.
 */
export declare function getMercadoPagoWebhookUrl(): string;
/** URL final del cliente (/estatusMP) tras el redirect de la pasarela. */
export declare function buildMercadoPagoClientReturnUrl(queryString?: string): string;
/**
 * URL que Mercado Pago usa en back_urls.
 * Prioridad: MP_BACK_URL → cliente HTTPS → redirect público de pasarela.
 */
export declare function buildMercadoPagoReturnUrl(): string;
export declare function buildMercadoPagoBackUrls(): {
    success: string;
    failure: string;
    pending: string;
};
export declare function buildMercadoPagoPreferenceReturnConfig(): {
    back_urls: {
        success: string;
        failure: string;
        pending: string;
    };
    auto_return?: "approved";
};
export declare function getMercadoPagoRuntimeSummary(): {
    hasToken: boolean;
    credentialKind: string;
    checkoutTest: boolean;
    sandbox: boolean;
    legacyTestPrefix: boolean;
    webhookUrl: string;
    backUrl: string;
};
/**
 * En modo test no excluimos débito (tarjetas de prueba débito/crédito).
 * En producción mantenemos solo crédito + saldo MP.
 */
export declare function buildMercadoPagoPreferencePaymentMethods(): {
    excluded_payment_types: {
        id: string;
    }[];
    installments: number;
};
/** preference_id viene en la API de MP pero no está tipado en PaymentResponse del SDK. */
export declare function getMercadoPagoPaymentPreferenceId(payment: Record<string, unknown> | null | undefined): string | null;
export {};
//# sourceMappingURL=mercadopago.helpers.d.ts.map