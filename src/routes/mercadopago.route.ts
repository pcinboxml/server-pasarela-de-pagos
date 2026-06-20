import { Router } from "express";
//import { payMP, webhook } from "./../controllers/mercadopago.controller";
import {
  preferencePago,
  getPaymentById,
  checkoutReturnRedirect,
} from "./../controllers/mercadopago.controller";
import { MiddleAuthRoute, MiddleAuthRouteOptional } from "./../middleware/index.middleware";

const router = Router();

router.get("/checkout-return", checkoutReturnRedirect);
router.post("/preferencePago", MiddleAuthRoute, preferencePago);
router.post("/getPaymentById", MiddleAuthRouteOptional, getPaymentById);

// router.post("/payMP", payMP);
// router.post("/webhook", webhook);

export default router;
