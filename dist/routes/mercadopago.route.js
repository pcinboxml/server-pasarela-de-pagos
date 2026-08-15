"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = require("express");
//import { payMP, webhook } from "./../controllers/mercadopago.controller";
const mercadopago_controller_1 = require("./../controllers/mercadopago.controller");
const index_middleware_1 = require("./../middleware/index.middleware");
const router = (0, express_1.Router)();
router.get("/checkout-return", mercadopago_controller_1.checkoutReturnRedirect);
router.post("/preferencePago", index_middleware_1.MiddleAuthRoute, mercadopago_controller_1.preferencePago);
router.post("/getPaymentById", index_middleware_1.MiddleAuthRouteOptional, mercadopago_controller_1.getPaymentById);
router.get("/payment_methods/installments", mercadopago_controller_1.getPaymentInstallments);
// router.post("/payMP", payMP);
// router.post("/webhook", webhook);
exports.default = router;
//# sourceMappingURL=mercadopago.route.js.map