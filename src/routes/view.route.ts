import { Router } from "express";
import { estatusPay } from "../controllers/view.controller";

const router = Router();

router.get("/estatusPay", estatusPay);

export default router;
