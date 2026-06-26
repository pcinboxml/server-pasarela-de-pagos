"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.postOperationalAlert = postOperationalAlert;
const operational_alert_util_1 = require("../utils/operational-alert.util");
function isAuthorized(req) {
    const configuredKey = process.env.OPERATIONAL_ALERT_INTERNAL_KEY?.trim();
    if (!configuredKey) {
        return false;
    }
    const headerKey = String(req.headers["x-operational-alert-key"] || "");
    return headerKey === configuredKey;
}
async function postOperationalAlert(req, res) {
    if (!isAuthorized(req)) {
        return res.status(401).json({
            ok: false,
            message: "No autorizado",
        });
    }
    const body = req.body;
    if (!body.level || !body.context || !body.message) {
        return res.status(400).json({
            ok: false,
            message: "Faltan level, context o message",
        });
    }
    await (0, operational_alert_util_1.notifyOperationalAlert)({
        level: body.level,
        context: body.context,
        message: body.message,
        ...(body.details !== undefined ? { details: body.details } : {}),
        ...(body.dedupeKey ? { dedupeKey: body.dedupeKey } : {}),
    });
    return res.status(200).json({ ok: true });
}
//# sourceMappingURL=operational-alert.controller.js.map