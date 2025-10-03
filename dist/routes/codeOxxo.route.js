"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = require("express");
const codeOxxo_controller_1 = require("./../controllers/codeOxxo.controller");
const router = (0, express_1.Router)();
router.get("/downloadCodeBar/:valueBar", codeOxxo_controller_1.downloadCodeBar);
exports.default = router;
//# sourceMappingURL=codeOxxo.route.js.map