type MercadoPagoPreferenceUrls = {
    init_point?: string | null;
    sandbox_init_point?: string | null;
};
/**
 * Checkout Pro (regla MP):
 * - SÍ: credenciales de la pestaña "Producción" (APP_USR-...) + usuarios de prueba.
 * - NO: credenciales "Test" (prefijo TEST-).
 *
 * En local, APP_USR del vendedor DE PRUEBA va en MP_TEST_ACCESS_TOKEN (MP_CHECKOUT_TEST=true).
 * APP_USR de la cuenta real de PCinBOX solo cuando el comprador también es real.
 */
export declare function isMercadoPagoSandbox(): boolean;
export declare function getMercadoPagoAccessToken(): string;
export declare function isMercadoPagoCheckoutTestMode(): boolean;
export declare function isMercadoPagoTestAccessToken(token?: string): boolean;
export declare function assertMercadoPagoProductionCredentials(): void;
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
    sandbox: boolean;
    testToken: boolean;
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