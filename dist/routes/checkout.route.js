"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = require("express");
const index_middleware_1 = require("../middleware/index.middleware");
const checkout_controller_1 = require("../controllers/checkout.controller");
const router = (0, express_1.Router)();
router.post("/quote", index_middleware_1.MiddleAuthRoute, checkout_controller_1.getCheckoutQuote);
router.post("/calculateGroupQuote", index_middleware_1.MiddleAuthRoute, checkout_controller_1.getCalculateGroupQuote);
router.post("/eligibility", index_middleware_1.MiddleAuthRoute, checkout_controller_1.getCheckoutEligibility);
router.post("/delivery-validate", index_middleware_1.MiddleAuthRoute, checkout_controller_1.validateDelivery);
router.post("/validate", index_middleware_1.MiddleAuthRoute, checkout_controller_1.validateCheckout);
exports.default = router;
//# sourceMappingURL=checkout.route.js.map