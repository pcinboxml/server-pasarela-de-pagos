"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = require("express");
const view_controller_1 = require("../controllers/view.controller");
const router = (0, express_1.Router)();
router.get("/estatusPay", view_controller_1.estatusPay);
router.get("/successMP", view_controller_1.successMP);
router.get("/failedMP", view_controller_1.failedMP);
router.get("/pendingMP", view_controller_1.pendingMP);
exports.default = router;
//# sourceMappingURL=view.route.js.map