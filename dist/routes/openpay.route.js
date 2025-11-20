"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = require("express");
const openpay_controller_1 = require("../controllers/openpay.controller");
const router = (0, express_1.Router)();
router.post("/getDataOrderOpenPay", openpay_controller_1.getDataOrderOpenPay);
router.post("/generateLinkOpenPay", openpay_controller_1.generateLinkOpenPay);
router.post("/WebhookOpenPay", openpay_controller_1.WebhookOpenPay);
router.post("/retryPaymentOpenPay", openpay_controller_1.retryPaymentOpenPay);
router.post("/cancelledPaymantOpenPay", openpay_controller_1.cancelledPaymantOpenPay);
exports.default = router;
//# sourceMappingURL=openpay.route.js.map