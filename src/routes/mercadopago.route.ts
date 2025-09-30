import { Router } from "express";
import {
  saveCard,
  getCardByUser,
  cancelledPayAndRefun,
  payment,
} from "./../controllers/mercadopago.controller";

const router = Router();

router.post("/payment", payment);
router.post("/saveCard", saveCard);
router.post("/getCardByUser", getCardByUser);
router.post("/cancelledPayAndRefun", cancelledPayAndRefun);

export default router;
