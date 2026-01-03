"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = require("express");
const view_controller_1 = require("../controllers/view.controller");
const router = (0, express_1.Router)();
router.get("/estatusPay", view_controller_1.estatusPay);
exports.default = router;
//# sourceMappingURL=view.route.js.map