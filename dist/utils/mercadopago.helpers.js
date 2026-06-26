"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.isMercadoPagoSandbox = isMercadoPagoSandbox;
exports.getMercadoPagoAccessToken = getMercadoPagoAccessToken;
exports.hasMercadoPagoAccessToken = hasMercadoPagoAccessToken;
exports.getMercadoPagoCredentialKind = getMercadoPagoCredentialKind;
exports.isMercadoPagoLegacyTestAccessToken = isMercadoPagoLegacyTestAccessToken;
exports.isMercadoPagoTestAccessToken = isMercadoPagoTestAccessToken;
exports.isMercadoPagoCheckoutTestMode = isMercadoPagoCheckoutTestMode;
exports.assertMercadoPagoProductionCredentials = assertMercadoPagoProductionCredentials;
exports.shouldUseMercadoPagoSandboxCheckoutUrl = shouldUseMercadoPagoSandboxCheckoutUrl;
exports.resolveMercadoPagoCheckoutUrl = resolveMercadoPagoCheckoutUrl;
exports.getAppClientBaseUrl = getAppClientBaseUrl;
exports.getPasarelaPublicBaseUrl = getPasarelaPublicBaseUrl;
exports.isMercadoPagoCompatibleBackUrl = isMercadoPagoCompatibleBackUrl;
exports.getMercadoPagoWebhookUrl = getMercadoPagoWebhookUrl;
exports.buildMercadoPagoClientReturnUrl = buildMercadoPagoClientReturnUrl;
exports.buildMercadoPagoReturnUrl = buildMercadoPagoReturnUrl;
exports.buildMercadoPagoBackUrls = buildMercadoPagoBackUrls;
exports.buildMercadoPagoPreferenceReturnConfig = buildMercadoPagoPreferenceReturnConfig;
exports.getMercadoPagoRuntimeSummary = getMercadoPagoRuntimeSummary;
exports.buildMercadoPagoPreferencePaymentMethods = buildMercadoPagoPreferencePaymentMethods;
exports.getMercadoPagoPaymentPreferenceId = getMercadoPagoPaymentPreferenceId;
/**
 * Checkout Pro (Mercado Pago):
 * - Válido: APP_USR-... del vendedor de prueba (pestaña Producción en Tu integración).
 * - Obsoleto para Checkout Pro: prefijo TEST- (credenciales antiguas de la pestaña Test).
 *
 * MP_ACCESS_TOKEN acepta APP_USR de prueba o de producción real.
 * MP_TEST_ACCESS_TOKEN es opcional (alias cuando MP_CHECKOUT_TEST=true).
 */
function isMercadoPagoSandbox() {
    return process.env.MP_SANDBOX === "true";
}
function getMercadoPagoAccessToken() {
    const testToken = process.env.MP_TEST_ACCESS_TOKEN?.trim() || "";
    const prodToken = process.env.MP_ACCESS_TOKEN?.trim() || "";
    if (process.env.MP_CHECKOUT_TEST === "true") {
        return testToken || prodToken;
    }
    return prodToken || testToken;
}
function hasMercadoPagoAccessToken() {
    return Boolean(getMercadoPagoAccessToken().trim());
}
function getMercadoPagoCredentialKind() {
    const token = getMercadoPagoAccessToken().trim();
    if (!token)
        return "missing";
    if (token.startsWith("APP_USR-"))
        return "APP_USR";
    if (token.startsWith("TEST-"))
        return "TEST-";
    return "custom";
}
/** Prefijo TEST- (credenciales antiguas). APP_USR- también es válido en Mercado de pruebas. */
function isMercadoPagoLegacyTestAccessToken(token) {
    const value = (token ?? getMercadoPagoAccessToken() ?? "").trim();
    return value.startsWith("TEST-");
}
/** @deprecated Usar isMercadoPagoLegacyTestAccessToken */
function isMercadoPagoTestAccessToken(token) {
    return isMercadoPagoLegacyTestAccessToken(token);
}
/**
 * Checkout con usuarios/tarjetas de prueba.
 * En local se activa automáticamente si hay token; en prod solo con MP_CHECKOUT_TEST=true.
 */
function isMercadoPagoCheckoutTestMode() {
    if (process.env.MP_CHECKOUT_TEST === "false")
        return false;
    if (process.env.MP_CHECKOUT_TEST === "true")
        return hasMercadoPagoAccessToken();
    if (process.env.NODE_ENV === "local")
        return hasMercadoPagoAccessToken();
    return false;
}
function assertMercadoPagoProductionCredentials() {
    const token = getMercadoPagoAccessToken().trim();
    if (!token) {
        throw new Error("Mercado Pago: falta MP_ACCESS_TOKEN.");
    }
    if (isMercadoPagoLegacyTestAccessToken(token)) {
        throw new Error("Mercado Pago: el access token usa el prefijo obsoleto TEST-. Usa credenciales APP_USR- del vendedor de prueba (Tu integración → Cuentas de prueba → Producción).");
    }
}
function shouldUseMercadoPagoSandboxCheckoutUrl() {
    return isMercadoPagoSandbox() || isMercadoPagoCheckoutTestMode();
}
function resolveMercadoPagoCheckoutUrl(preference) {
    if (shouldUseMercadoPagoSandboxCheckoutUrl()) {
        return (preference.sandbox_init_point?.trim() ||
            preference.init_point?.trim() ||
            "");
    }
    return (preference.init_point?.trim() ||
        preference.sandbox_init_point?.trim() ||
        "");
}
function getAppClientBaseUrl() {
    return (process.env.BASE_URL_APP_CLIENT || "http://localhost:3000").replace(/\/$/, "");
}
function getPasarelaPublicBaseUrl() {
    const configured = process.env.BASE_URL_PASARELA ||
        process.env.BASE_URL_API_PAGOS ||
        "";
    if (configured) {
        return configured.replace(/\/$/, "").replace(/\/api\/v1$/, "");
    }
    if (process.env.NODE_ENV === "local") {
        return `http://localhost:${process.env.PORT || 8009}`;
    }
    return "https://server-pasarela-de-pagos-2e4098db43ab.herokuapp.com";
}
/** Mercado Pago exige HTTPS y rechaza localhost/127.0.0.1 con auto_return. */
function isMercadoPagoCompatibleBackUrl(url) {
    try {
        const parsed = new URL(url.trim());
        if (parsed.protocol !== "https:")
            return false;
        const host = parsed.hostname.toLowerCase();
        if (host === "localhost" || host === "127.0.0.1" || host.endsWith(".local")) {
            return false;
        }
        return Boolean(parsed.hostname);
    }
    catch {
        return false;
    }
}
/**
 * Webhook: en local usar ngrok (MP_WEBHOOK_URL).
 * En prod usar la URL pública de la pasarela.
 */
function getMercadoPagoWebhookUrl() {
    const configured = process.env.MP_WEBHOOK_URL?.trim();
    if (configured) {
        return configured.replace(/\/$/, "");
    }
    return `${getPasarelaPublicBaseUrl()}/api/v1/mercadopago/webHookMP`;
}
/** URL final del cliente (/estatusMP) tras el redirect de la pasarela. */
function buildMercadoPagoClientReturnUrl(queryString) {
    const base = `${getAppClientBaseUrl()}/estatusMP`;
    if (!queryString) {
        return base;
    }
    return `${base}?${queryString.replace(/^\?/, "")}`;
}
function buildMercadoPagoPasarelaReturnUrl() {
    return `${getPasarelaPublicBaseUrl()}/api/v1/mercadopago/checkout-return`;
}
/**
 * URL que Mercado Pago usa en back_urls.
 * Prioridad: MP_BACK_URL → cliente HTTPS → redirect público de pasarela.
 */
function buildMercadoPagoReturnUrl() {
    const explicit = process.env.MP_BACK_URL?.trim();
    if (explicit && isMercadoPagoCompatibleBackUrl(explicit)) {
        return explicit.replace(/\/$/, "");
    }
    const clientReturn = buildMercadoPagoClientReturnUrl();
    if (isMercadoPagoCompatibleBackUrl(clientReturn)) {
        return clientReturn;
    }
    const pasarelaReturn = buildMercadoPagoPasarelaReturnUrl();
    if (isMercadoPagoCompatibleBackUrl(pasarelaReturn)) {
        return pasarelaReturn;
    }
    return clientReturn;
}
function buildMercadoPagoBackUrls() {
    const returnUrl = buildMercadoPagoReturnUrl();
    return {
        success: returnUrl,
        failure: returnUrl,
        pending: returnUrl,
    };
}
function buildMercadoPagoPreferenceReturnConfig() {
    const back_urls = buildMercadoPagoBackUrls();
    if (!back_urls.success?.trim()) {
        throw new Error("Mercado Pago: back_urls.success vacío. Configura BASE_URL_APP_CLIENT con tu URL HTTPS de ngrok (ej. https://xxx.ngrok-free.dev).");
    }
    if (!isMercadoPagoCompatibleBackUrl(back_urls.success)) {
        throw new Error(`Mercado Pago no acepta "${back_urls.success}" como back_url. Usa HTTPS público (ngrok), no localhost. Actualiza BASE_URL_APP_CLIENT en .env.local.`);
    }
    return {
        back_urls,
        auto_return: "approved",
    };
}
function getMercadoPagoRuntimeSummary() {
    return {
        hasToken: hasMercadoPagoAccessToken(),
        credentialKind: getMercadoPagoCredentialKind(),
        checkoutTest: isMercadoPagoCheckoutTestMode(),
        sandbox: isMercadoPagoSandbox(),
        legacyTestPrefix: isMercadoPagoLegacyTestAccessToken(),
        webhookUrl: getMercadoPagoWebhookUrl(),
        backUrl: buildMercadoPagoReturnUrl(),
    };
}
/**
 * En modo test no excluimos débito (tarjetas de prueba débito/crédito).
 * En producción mantenemos solo crédito + saldo MP.
 */
function buildMercadoPagoPreferencePaymentMethods() {
    const offlineTypes = [
        { id: "ticket" },
        { id: "bank_transfer" },
        { id: "atm" },
    ];
    if (isMercadoPagoCheckoutTestMode()) {
        return {
            excluded_payment_types: offlineTypes,
            installments: 6,
        };
    }
    return {
        excluded_payment_types: [...offlineTypes, { id: "debit_card" }],
        installments: 6,
    };
}
/** preference_id viene en la API de MP pero no está tipado en PaymentResponse del SDK. */
function getMercadoPagoPaymentPreferenceId(payment) {
    if (!payment)
        return null;
    const direct = payment.preference_id ?? payment.preferenceId;
    if (typeof direct === "string" && direct.trim()) {
        return direct.trim();
    }
    const poi = payment.point_of_interaction;
    const transactionData = poi?.transaction_data;
    const fromPoi = transactionData?.preference_id ?? transactionData?.preferenceId;
    if (typeof fromPoi === "string" && fromPoi.trim()) {
        return fromPoi.trim();
    }
    return null;
}
//# sourceMappingURL=mercadopago.helpers.js.map