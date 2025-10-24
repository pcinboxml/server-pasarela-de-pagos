import { Router } from "express";
import { successPayMP } from "../controllers/view.controller";

const router = Router();

router.get("/successMP", successPayMP);

export default router;
