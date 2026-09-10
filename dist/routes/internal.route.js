"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = require("express");
const delivery_status_email_controller_1 = require("../controllers/delivery-status-email.controller");
const operational_alert_controller_1 = require("../controllers/operational-alert.controller");
const router = (0, express_1.Router)();
router.post("/internal/operational-alert", operational_alert_controller_1.postOperationalAlert);
router.post("/internal/delivery-status-email", delivery_status_email_controller_1.postDeliveryStatusEmail);
exports.default = router;
//# sourceMappingURL=internal.route.js.map