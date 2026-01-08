import { Router } from "express";
//import { payMP, webhook } from "./../controllers/mercadopago.controller";
import {
  preferencePago,
  getPaymentById,
} from "./../controllers/mercadopago.controller";
import { MiddleAuthRoute } from "./../middleware/index.middleware";

const router = Router();

router.post("/preferencePago", MiddleAuthRoute, preferencePago);
router.post("/getPaymentById", MiddleAuthRoute, getPaymentById);

// router.post("/payMP", payMP);
// router.post("/webhook", webhook);

export default router;
