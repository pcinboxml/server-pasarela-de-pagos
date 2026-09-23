"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.resolveMercadoPagoWebhookUrl = resolveMercadoPagoWebhookUrl;
exports.parseMercadoPagoWebhookEvent = parseMercadoPagoWebhookEvent;
exports.extractMercadoPagoPaymentId = extractMercadoPagoPaymentId;
exports.syncMercadoPagoPaymentById = syncMercadoPagoPaymentById;
exports.handleMercadoPagoWebhookRequest = handleMercadoPagoWebhookRequest;
const mercadopago_1 = require("mercadopago");
const mercadopago_2 = require("../config/mercadopago");
const paymentWebhook_service_1 = require("./paymentWebhook.service");
const webhookRetry_util_1 = require("../utils/webhookRetry.util");
const webhook_dedup_service_1 = require("./webhook-dedup.service");
function resolveMercadoPagoWebhookUrl() {
    const fromEnv = process.env.MP_WEBHOOK_URL?.trim();
    if (fromEnv)
        return fromEnv;
    const basePasarela = process.env.BASE_URL_PASARELA?.trim();
    if (basePasarela) {
        return `${basePasarela.replace(/\/$/, "")}/api/v1/mercadopago/webHookMP`;
    }
    return "https://server-pasarela-de-pagos-2e4098db43ab.herokuapp.com/api/v1/mercadopago/webHookMP";
}
function parseMercadoPagoWebhookEvent(req) {
    let payload = req.body;
    if (Buffer.isBuffer(payload)) {
        try {
            payload = JSON.parse(payload.toString("utf8"));
        }
        catch {
            payload = {};
        }
    }
    else if (typeof payload === "string" && payload.length > 0) {
        try {
            payload = JSON.parse(payload);
        }
        catch {
            payload = {};
        }
    }
    const event = (payload ?? {});
    if (!event.type && typeof req.query?.topic === "string") {
        event.type = req.query.topic;
    }
    if (!event.data?.id) {
        const queryId = req.query?.["data.id"] ?? req.query?.id;
        if (queryId != null && String(queryId).length > 0) {
            event.data = { id: String(queryId) };
        }
    }
    return event;
}
function extractMercadoPagoPaymentId(event) {
    const paymentId = event?.data?.id ?? event?.id;
    if (paymentId == null || paymentId === "")
        return null;
    return String(paymentId);
}
async function syncMercadoPagoPaymentById(paymentId) {
    const payment = new mercadopago_1.Payment(mercadopago_2.sdkMp);
    const respPayment = await payment.get({ id: paymentId });
    const status = respPayment?.status;
    if (!(0, paymentWebhook_service_1.isMercadoPagoWebhookActionable)(status)) {
        return null;
    }
    const orderStatus = (0, paymentWebhook_service_1.mapMercadoPagoStatusToOrderStatus)(status);
    if (!orderStatus) {
        return null;
    }
    const metadata = respPayment.metadata ?? {};
    const orderIdMeta = Number(metadata?.id_order ?? metadata?.idOrder);
    const userIdMeta = Number(metadata?.id_user ?? metadata?.idUser);
    if (!orderIdMeta) {
        console.warn("[webhook] MP: metadata sin id de orden", metadata);
        return null;
    }
    const webhookPayload = {
        provider: "mercadopago",
        orderId: orderIdMeta,
        payMethod: "mercadopago",
        orderStatus,
        externalPaymentId: paymentId,
        paymentPlan: respPayment?.installments ?? null,
        updatedAt: respPayment?.date_approved?.toString() || new Date(),
    };
    if (userIdMeta) {
        webhookPayload.userId = userIdMeta;
    }
    if (orderStatus === "paid") {
        webhookPayload.paidAmount = Number(respPayment.transaction_amount ?? 0);
    }
    const eventId = (0, webhook_dedup_service_1.buildMercadoPagoWebhookEventId)(paymentId, {
        action: String(respPayment.status ?? orderStatus),
        type: "payment",
    });
    const shouldProcess = await (0, webhook_dedup_service_1.shouldProcessWebhookEvent)({
        gateway: "mercadopago",
        eventId,
        orderId: orderIdMeta,
    });
    if (!shouldProcess) {
        console.log("[webhook] MP: evento duplicado omitido", { paymentId, eventId });
        return null;
    }
    const result = await (0, paymentWebhook_service_1.processPaymentWebhook)(webhookPayload);
    (0, paymentWebhook_service_1.emitPaymentWebhookSideEffects)(result);
    return result;
}
async function handleMercadoPagoWebhookRequest(req) {
    const event = parseMercadoPagoWebhookEvent(req);
    console.log("event", event);
    if (event.type !== "payment" && event.topic !== "payment") {
        return null;
    }
    const paymentId = extractMercadoPagoPaymentId(event);
    if (!paymentId) {
        return null;
    }
    try {
        return await syncMercadoPagoPaymentById(paymentId);
    }
    catch (error) {
        console.warn("[webhook] MP: no se pudo consultar el pago", {
            paymentId,
            error,
        });
        if ((0, webhookRetry_util_1.isRetryableWebhookError)(error)) {
            throw error;
        }
        return null;
    }
}
//# sourceMappingURL=mercadopagoWebhook.service.js.map