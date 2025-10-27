"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = require("express");
const mercadopago_controller_1 = require("./../controllers/mercadopago.controller");
const router = (0, express_1.Router)();
router.post("/payMP", mercadopago_controller_1.payMP);
router.post("/webhook", mercadopago_controller_1.webhook);
exports.default = router;
//# sourceMappingURL=mercadopago.route.js.map