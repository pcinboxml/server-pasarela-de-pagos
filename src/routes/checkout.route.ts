import { Router } from "express";
import { MiddleAuthRoute } from "../middleware/index.middleware";
import { getCheckoutQuote, getCheckoutEligibility, validateCheckout } from "../controllers/checkout.controller";

const router = Router();

router.post("/quote", MiddleAuthRoute, getCheckoutQuote);
router.post("/eligibility", MiddleAuthRoute, getCheckoutEligibility);
router.post("/validate", MiddleAuthRoute, validateCheckout);

export default router;
