import { Router } from "express";
import {
  estatusPay,
  failedMP,
  pendingMP,
  posPagoEstatus,
  posPagoEstado,
  posPagoPagar,
  posPagoProcesar,
  successMP,
} from "../controllers/view.controller";

import {
  blockPosPagoScanners,
  posPagoPayLimiter,
  posPagoViewLimiter,
} from "../utils/posPagoGuard.util";
import {
  posPagoCodeLimiter,
  requirePosPagoAccess,
  verifyPosPagoCode,
} from "../utils/posPagoAccess.util";

const router = Router();

router.get("/estatusPay", estatusPay);
router.get("/successMP", successMP);
router.get("/failedMP", failedMP);
router.get("/pendingMP", pendingMP);
// Estatus de links de pago del POS (MP / OpenPay)
const posPagoRead = [blockPosPagoScanners, posPagoViewLimiter.middleware];
// Código de verificación: sin él no se ve ni se paga el link (solo /estado queda abierto).
router.post(
  "/pos-pago/:referencia/verificar",
  blockPosPagoScanners,
  posPagoCodeLimiter.middleware,
  verifyPosPagoCode,
);
router.get("/pos-pago/:referencia", ...posPagoRead, requirePosPagoAccess, posPagoEstatus);
router.get("/pos-pago/:referencia/estado", ...posPagoRead, posPagoEstado);
router.get("/pos-pago/:referencia/pagar", ...posPagoRead, requirePosPagoAccess, posPagoPagar);
router.post(
  "/pos-pago/:referencia/procesar",
  blockPosPagoScanners,
  posPagoPayLimiter.middleware,
  requirePosPagoAccess,
  posPagoProcesar,
);

export default router;
