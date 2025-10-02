import { Router } from "express";
import {
  saveCard,
  getCardByUser,
  cancelledPayAndRefun,
  payment,
  getCustomerId,
  createToken,
} from "./../controllers/mercadopago.controller";

const router = Router();

router.post("/payment", payment);
router.post("/saveCard", saveCard);
router.post("/getCardByUser", getCardByUser);
router.post("/cancelledPayAndRefun", cancelledPayAndRefun);
router.post("/getCustomerId", getCustomerId);
router.post("/createToken", createToken);

export default router;
