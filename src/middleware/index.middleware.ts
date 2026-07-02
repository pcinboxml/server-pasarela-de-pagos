import { NextFunction, Response } from "express";
import jwt from "jsonwebtoken";
import dotenv from "dotenv";
import CustomRequestI from "./../interface/customrequest.interface";
import { prisma } from "./../db/prismaClient";

const envFile =
  process.env.NODE_ENV === "local" ? ".env.local" : ".env.prod";
dotenv.config({ path: envFile });

export const MiddleAuthRoute = async (
  req: CustomRequestI,
  res: Response,
  next: NextFunction
) => {
  const authHeader = req.headers.authorization;

  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    return res.status(401).json({ message: "Token no proporcionado" });
  }

  const token = authHeader.split(" ")[1];

  try {
    if (
      !token ||
      token === "null" ||
      token === "undefined" ||
      token === "false"
    ) {
      return res.status(401).json({ message: "Token no proporcionado" });
    }

    const secret = process.env.KEY_JWT || "";
    const decoded: any = jwt.verify(token!, secret);

    if (decoded) {
      if (!decoded.idUser) {
        const slcUser = await prisma.users.findFirst({
          where: {
            email: decoded.email,
          },
          select: {
            idUser: true,
          },
        });

        req.idUser = slcUser?.idUser;
        if (!req.idUser) {
          return res.status(401).json({ message: "Usuario no encontrado" });
        }
        next();
        return;
      }
      req.idUser = decoded.idUser;
      if (!req.idUser) {
        return res.status(401).json({ message: "Usuario no autenticado" });
      }
      next();
      return;
    } else {
      return res.status(401).json({ message: "Token expirado o invalido" });
    }
  } catch (err) {
    return res.status(401).json({ message: "Token inválido o expirado" });
  }
};

/** Auth opcional: si hay token válido setea req.idUser; si no, continúa (p. ej. retorno de Mercado Pago). */
export const MiddleAuthRouteOptional = async (
  req: CustomRequestI,
  res: Response,
  next: NextFunction,
) => {
  const authHeader = req.headers.authorization;

  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    return next();
  }

  const token = authHeader.split(" ")[1];

  if (
    !token ||
    token === "null" ||
    token === "undefined" ||
    token === "false"
  ) {
    return next();
  }

  try {
    const secret = process.env.KEY_JWT || "";
    const decoded: any = jwt.verify(token, secret);

    if (decoded?.idUser) {
      req.idUser = decoded.idUser;
    } else if (decoded?.email) {
      const slcUser = await prisma.users.findFirst({
        where: { email: decoded.email },
        select: { idUser: true },
      });
      req.idUser = slcUser?.idUser;
    }
  } catch {
    // Token inválido o expirado: no bloquear (lookup por paymentId/preferenceId)
  }

  next();
};
