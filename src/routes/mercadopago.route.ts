import { Router } from "express";
//import { payMP, webhook } from "./../controllers/mercadopago.controller";
import {
  preferencePago,
  webHookMP,
} from "./../controllers/mercadopago.controller";
import { MiddleAuthRoute } from "./../middleware/index.middleware";

const router = Router();

router.post("/preferencePago", MiddleAuthRoute, preferencePago);

// router.post("/payMP", payMP);
// router.post("/webhook", webhook);

export default router;
