"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = require("express");
const order_cancellation_controller_1 = require("../controllers/order-cancellation.controller");
const index_middleware_1 = require("../middleware/index.middleware");
const router = (0, express_1.Router)();
router.post("/cancelOrder", index_middleware_1.MiddleAuthRoute, order_cancellation_controller_1.cancelOrder);
router.post("/canCancelOrder", index_middleware_1.MiddleAuthRoute, order_cancellation_controller_1.canCancelOrder);
exports.default = router;
//# sourceMappingURL=orders.route.js.map