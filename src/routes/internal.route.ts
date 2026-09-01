import { Router } from "express";
import { postDeliveryStatusEmail } from "../controllers/delivery-status-email.controller";
import { postOperationalAlert } from "../controllers/operational-alert.controller";

const router = Router();

router.post("/internal/operational-alert", postOperationalAlert);
router.post("/internal/delivery-status-email", postDeliveryStatusEmail);

export default router;
