import { Router } from "express";
import {
  adminCancelOrder,
  adminCanCancelOrder,
  cancelOrder,
  canCancelOrder,
} from "../controllers/order-cancellation.controller";
import { MiddleAuthRoute } from "../middleware/index.middleware";
import { MiddleAdminRoute } from "../middleware/requireAdmin.middleware";

const router = Router();

router.post("/cancelOrder", MiddleAuthRoute, cancelOrder);
router.post("/canCancelOrder", MiddleAuthRoute, canCancelOrder);
router.post("/admin/canCancelOrder", ...MiddleAdminRoute, adminCanCancelOrder);
router.post("/admin/cancelOrder", ...MiddleAdminRoute, adminCancelOrder);

export default router;
