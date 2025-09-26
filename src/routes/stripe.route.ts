import { Router } from "express";
import {
  createOrderCash,
  weebHook,
  getOrderCash,
} from "./../controllers/stripe.controller";

const router = Router();

router.post("/getOrderCash", getOrderCash);
router.post("/createOrderCash", createOrderCash);
router.post("/webhookOxxo", weebHook);

export default router;
