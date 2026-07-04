import { Router } from "express";
import { MiddleAuthRoute } from "../middleware/index.middleware";
import { getCheckoutQuote, getCheckoutEligibility, validateCheckout, validateDelivery, getCalculateGroupQuote } from "../controllers/checkout.controller";

const router = Router();

router.post("/quote", MiddleAuthRoute, getCheckoutQuote);
router.post("/calculateGroupQuote", MiddleAuthRoute, getCalculateGroupQuote);
router.post("/eligibility", MiddleAuthRoute, getCheckoutEligibility);
router.post("/delivery-validate", MiddleAuthRoute, validateDelivery);
router.post("/validate", MiddleAuthRoute, validateCheckout);

export default router;
