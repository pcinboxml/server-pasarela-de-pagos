import { Router } from "express";
import { createOrder, weebHook } from "./../controllers/stripe.controller";

const router = Router();

router.post("/createOrder", createOrder);
router.post("/webhookOxxo", weebHook);

export default router;
