import { Router } from "express";
import { getAllCardUser } from "./../controllers/card.controller";
const router = Router();

router.get("/getAllCardUser", getAllCardUser);

export default router;
