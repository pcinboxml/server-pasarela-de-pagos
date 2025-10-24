import { Router } from "express";
import { payMP, webhook } from "./../controllers/mercadopago.controller";

const router = Router();

router.post("/payMP", payMP);
router.post("/webhook", webhook);

export default router;
