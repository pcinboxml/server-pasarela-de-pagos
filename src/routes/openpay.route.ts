import { Router } from "express";
import {
  cancelledPaymantOpenPay,
  generateLinkOpenPay,
  getDataOrderOpenPay,
  retryPaymentOpenPay,
  WebhookOpenPay,
} from "../controllers/openpay.controller";

const router = Router();

router.post("/getDataOrderOpenPay", getDataOrderOpenPay);
router.post("/generateLinkOpenPay", generateLinkOpenPay);
router.post("/WebhookOpenPay", WebhookOpenPay);
router.post("/retryPaymentOpenPay", retryPaymentOpenPay);
router.post("/cancelledPaymantOpenPay", cancelledPaymantOpenPay);

export default router;
