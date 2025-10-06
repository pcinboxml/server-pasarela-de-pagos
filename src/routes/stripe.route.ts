import { Router } from "express";
import {
  createOrderCash,
  weebHook,
  getOrderCash,
  saveCard,
  getCardByUser,
  paymentWithCard,
  paymentInSucursal,
} from "./../controllers/stripe.controller";

const router = Router();

router.post("/getOrderCash", getOrderCash);
router.post("/createOrderCash", createOrderCash);
router.post("/webhookOxxo", weebHook);
router.post("/saveCard", saveCard);
router.post("/getCardByUser", getCardByUser);
router.post("/paymentWithCard", paymentWithCard);
router.post("/paymentInSucursal", paymentInSucursal);

export default router;
