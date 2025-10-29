"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = require("express");
const stripe_controller_1 = require("./../controllers/stripe.controller");
const router = (0, express_1.Router)();
router.post("/getOrderCash", stripe_controller_1.getOrderCash);
router.post("/createOrderCash", stripe_controller_1.createOrderCash);
// router.post("/webhookOxxo", weebHook);
router.post("/saveCard", stripe_controller_1.saveCard);
router.post("/getCardByUser", stripe_controller_1.getCardByUser);
router.post("/paymentWithCard", stripe_controller_1.paymentWithCard);
router.post("/paymentInSucursal", stripe_controller_1.paymentInSucursal);
// router.post("/refundPayment", refundPayment);
router.post("/cancelledCompra", stripe_controller_1.cancelledCompra);
router.post("/updateStatusShipByOrden", stripe_controller_1.updateStatusShipByOrden);
router.post("/updateStatusPayByOrden", stripe_controller_1.updateStatusPayByOrden);
router.post("/removeCardByUser", stripe_controller_1.removeCardByUser);
exports.default = router;
//# sourceMappingURL=stripe.route.js.map