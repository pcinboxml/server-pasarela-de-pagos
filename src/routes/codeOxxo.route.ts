import { Router } from "express";
import { downloadCodeBar } from "./../controllers/codeOxxo.controller";

const router = Router();

router.get("/downloadCodeBar/:valueBar", downloadCodeBar);

export default router;
