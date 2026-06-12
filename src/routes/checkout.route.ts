import { Router } from "express";
import { MiddleAuthRoute } from "../middleware/index.middleware";
import { getCheckoutQuote } from "../controllers/checkout.controller";

const router = Router();

router.post("/quote", MiddleAuthRoute, getCheckoutQuote);

export default router;
