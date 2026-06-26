"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = require("express");
const openpay_controller_1 = require("../controllers/openpay.controller");
const order_cancellation_controller_1 = require("../controllers/order-cancellation.controller");
const index_middleware_1 = require("../middleware/index.middleware");
const router = (0, express_1.Router)();
router.post("/WebhookOpenPay", openpay_controller_1.WebhookOpenPay);
//Con Middleware
router.post("/getDataOrderOpenPay", openpay_controller_1.getDataOrderOpenPay);
router.post("/generateLinkOpenPay", index_middleware_1.MiddleAuthRoute, openpay_controller_1.generateLinkOpenPay);
router.post("/retryPaymentOpenPay", index_middleware_1.MiddleAuthRoute, openpay_controller_1.retryPaymentOpenPay);
router.post("/cancelledPaymantOpenPay", index_middleware_1.MiddleAuthRoute, openpay_controller_1.cancelledPaymantOpenPay);
router.post("/canCancelOrder", index_middleware_1.MiddleAuthRoute, order_cancellation_controller_1.canCancelOrder);
router.post("/changeStatusShipOrdenInvitado", index_middleware_1.MiddleAuthRoute, openpay_controller_1.changeStatusShipOrdenInvitado);
router.post("/updateStatusShipByOrden", index_middleware_1.MiddleAuthRoute, openpay_controller_1.updateStatusShipByOrden);
router.post("/updateStatusPayByOrden", index_middleware_1.MiddleAuthRoute, openpay_controller_1.updateStatusPayByOrden);
//Sin Middleware
router.post("/linkPayOnline", openpay_controller_1.linkPayOnline);
router.get("/linkHtmlOnline", openpay_controller_1.linkHtmlOnline);
router.post("/retryLinkPayOnline", openpay_controller_1.retryLinkPayOnline);
exports.default = router;
//# sourceMappingURL=openpay.route.js.map