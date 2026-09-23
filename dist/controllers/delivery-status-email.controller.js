"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.postDeliveryStatusEmail = postDeliveryStatusEmail;
const delivery_status_email_service_1 = require("../services/delivery-status-email.service");
function isAuthorized(req) {
    const configuredKey = process.env.DELIVERY_EMAIL_INTERNAL_KEY?.trim() ||
        process.env.OPERATIONAL_ALERT_INTERNAL_KEY?.trim();
    if (!configuredKey) {
        return false;
    }
    const headerKey = String(req.headers["x-delivery-email-key"] ||
        req.headers["x-operational-alert-key"] ||
        "");
    return headerKey === configuredKey;
}
async function postDeliveryStatusEmail(req, res) {
    if (!isAuthorized(req)) {
        return res.status(401).json({
            ok: false,
            message: "No autorizado",
        });
    }
    const orderId = Number(req.body?.orderId);
    const status = String(req.body?.status || "").trim();
    const idShipment = req.body?.idShipment == null ? null : Number(req.body.idShipment);
    const idSale = req.body?.idSale == null ? null : Number(req.body.idSale);
    if (!Number.isFinite(orderId) || orderId <= 0 || !status) {
        return res.status(400).json({
            ok: false,
            message: "Faltan orderId o status",
        });
    }
    await (0, delivery_status_email_service_1.notifyDeliveryStatusEmail)({
        orderId,
        status,
        idShipment: Number.isFinite(idShipment) ? idShipment : null,
        idSale: Number.isFinite(idSale) ? idSale : null,
    });
    return res.status(200).json({ ok: true });
}
//# sourceMappingURL=delivery-status-email.controller.js.map