import { Router } from "express";
import {
  createOrderCash,
  weebHook,
  getOrderCash,
  saveCard,
  getCardByUser,
  paymentWithCard,
  paymentInSucursal,
  // refundPayment,
  cancelledCompra,
  updateStatusShipByOrden,
  updateStatusPayByOrden,
  removeCardByUser,
} from "./../controllers/stripe.controller";

const router = Router();

router.post("/getOrderCash", getOrderCash);
router.post("/createOrderCash", createOrderCash);
// router.post("/webhookOxxo", weebHook);
router.post("/saveCard", saveCard);
router.post("/getCardByUser", getCardByUser);
router.post("/paymentWithCard", paymentWithCard);
router.post("/paymentInSucursal", paymentInSucursal);
// router.post("/refundPayment", refundPayment);
router.post("/cancelledCompra", cancelledCompra);
// router.post("/updateStatusShipByOrden", updateStatusShipByOrden);
// router.post("/updateStatusPayByOrden", updateStatusPayByOrden);
router.post("/removeCardByUser", removeCardByUser);

export default router;
