import { Router } from "express";
import { estatusPay, estatusMP } from "../controllers/view.controller";

const router = Router();

router.get("/estatusPay", estatusPay);
router.get("/estatusMP", estatusMP);

export default router;
