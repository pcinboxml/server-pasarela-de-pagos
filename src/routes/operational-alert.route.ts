import { Router } from "express";
import { postOperationalAlert } from "../controllers/operational-alert.controller";

const router = Router();

router.post("/internal/operational-alert", postOperationalAlert);

export default router;
