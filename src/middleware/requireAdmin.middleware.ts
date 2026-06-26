import { NextFunction, Response } from "express";
import CustomRequestI from "../interface/customrequest.interface";
import { prisma } from "../db/prismaClient";
import { MiddleAuthRoute } from "./index.middleware";

export const MiddleAdminRoute = [
  MiddleAuthRoute,
  async (req: CustomRequestI, res: Response, next: NextFunction) => {
    try {
      const user = await prisma.users.findFirst({
        where: { idUser: Number(req.idUser) },
        select: { role: true, active: true },
      });

      if (!user || user.active !== 1 || user.role !== "admin") {
        return res.status(403).json({
          ok: false,
          message: "Acceso restringido a administradores",
        });
      }

      next();
    } catch (error: any) {
      return res.status(500).json({
        ok: false,
        message: "No se pudo validar el rol de administrador",
        error: error.message,
      });
    }
  },
];
