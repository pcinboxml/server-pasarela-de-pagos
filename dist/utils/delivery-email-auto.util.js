"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.isDeliveryEmailAutoEnabled = isDeliveryEmailAutoEnabled;
/** Envío automático de correos de estatus (webhook, TechSmart, updateStatusShip). */
function isDeliveryEmailAutoEnabled() {
    return process.env.DELIVERY_EMAIL_AUTO_ENABLED === "true";
}
//# sourceMappingURL=delivery-email-auto.util.js.map