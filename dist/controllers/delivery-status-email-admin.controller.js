"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.adminSendDeliveryStatusEmail = adminSendDeliveryStatusEmail;
const delivery_status_email_service_1 = require("../services/delivery-status-email.service");
async function adminSendDeliveryStatusEmail(req, res) {
    const orderId = Number(req.body?.idOrder);
    const status = String(req.body?.status || "").trim();
    const force = req.body?.force === true;
    if (!Number.isFinite(orderId) || orderId <= 0 || !status) {
        return res.status(400).json({
            ok: false,
            message: "Faltan idOrder o status",
        });
    }
    try {
        await (0, delivery_status_email_service_1.notifyDeliveryStatusEmail)({
            orderId,
            status,
            source: "admin",
            force,
        });
        return res.status(200).json({
            ok: true,
            message: "Correo de estatus enviado",
            data: { idOrder: orderId, status },
        });
    }
    catch (error) {
        const message = error instanceof Error ? error.message : "No se pudo enviar el correo";
        return res.status(500).json({
            ok: false,
            message,
        });
    }
}
//# sourceMappingURL=delivery-status-email-admin.controller.js.map