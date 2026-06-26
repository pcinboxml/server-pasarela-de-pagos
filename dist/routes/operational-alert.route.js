"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = require("express");
const operational_alert_controller_1 = require("../controllers/operational-alert.controller");
const router = (0, express_1.Router)();
router.post("/internal/operational-alert", operational_alert_controller_1.postOperationalAlert);
exports.default = router;
//# sourceMappingURL=operational-alert.route.js.map