import { Router } from "express";
import {
  estatusPay,
  failedMP,
  pendingMP,
  successMP,
} from "../controllers/view.controller";

const router = Router();

router.get("/estatusPay", estatusPay);
router.get("/successMP", successMP);
router.get("/failedMP", failedMP);
router.get("/pendingMP", pendingMP);

export default router;
