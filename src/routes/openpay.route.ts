import { Router } from "express";
import {
  cancelledPaymantOpenPay,
  generateLinkOpenPay,
  getDataOrderOpenPay,
  retryPaymentOpenPay,
  WebhookOpenPay,
  reconcileOpenPayOrder,
  linkPayOnline,
  linkPayPosOpenPay,
  retryLinkPayOnline,
  changeStatusShipOrdenInvitado,
  linkHtmlOnline,
  updateStatusShipByOrden,
  updateStatusPayByOrden,
} from "../controllers/openpay.controller";
import { canCancelOrder } from "../controllers/order-cancellation.controller";

import { MiddleAuthRoute } from "../middleware/index.middleware";
import { MiddleAdminRoute } from "../middleware/requireAdmin.middleware";

const router = Router();

router.post("/WebhookOpenPay", WebhookOpenPay);

//Con Middleware
router.post("/getDataOrderOpenPay", MiddleAuthRoute, getDataOrderOpenPay);
router.post("/generateLinkOpenPay", MiddleAuthRoute, generateLinkOpenPay);
router.post("/retryPaymentOpenPay", MiddleAuthRoute, retryPaymentOpenPay);
router.post(
  "/cancelledPaymantOpenPay",
  MiddleAuthRoute,
  cancelledPaymantOpenPay,
);
router.post("/canCancelOrder", MiddleAuthRoute, canCancelOrder);
router.post(
  "/admin/reconcileOpenPayOrder",
  ...MiddleAdminRoute,
  reconcileOpenPayOrder,
);

router.post(
  "/changeStatusShipOrdenInvitado",
  MiddleAuthRoute,
  changeStatusShipOrdenInvitado,
);

router.post(
  "/updateStatusShipByOrden",
  MiddleAuthRoute,
  updateStatusShipByOrden,
);
router.post("/updateStatusPayByOrden", MiddleAuthRoute, updateStatusPayByOrden);

//Sin Middleware
router.post("/linkPayOnline", linkPayOnline);
// Solo servidor-a-servidor (valida X-POS-Internal-Secret)
router.post("/linkPayPos", linkPayPosOpenPay);
router.get("/linkHtmlOnline", linkHtmlOnline);
router.post("/retryLinkPayOnline", retryLinkPayOnline);
export default router;
