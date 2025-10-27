"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = require("express");
const view_controller_1 = require("../controllers/view.controller");
const router = (0, express_1.Router)();
router.get("/successMP", view_controller_1.successPayMP);
exports.default = router;
//# sourceMappingURL=view.route.js.map