"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.MiddleAuthRouteOptional = exports.MiddleAuthRoute = void 0;
const jsonwebtoken_1 = __importDefault(require("jsonwebtoken"));
require("../config/loadEnv");
const prismaClient_1 = require("./../db/prismaClient");
const MiddleAuthRoute = async (req, res, next) => {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith("Bearer ")) {
        return res.status(401).json({ message: "Token no proporcionado" });
    }
    const token = authHeader.split(" ")[1];
    try {
        if (!token ||
            token === "null" ||
            token === "undefined" ||
            token === "false") {
            return res.status(401).json({ message: "Token no proporcionado" });
        }
        const secret = process.env.KEY_JWT || "";
        const decoded = jsonwebtoken_1.default.verify(token, secret);
        if (decoded) {
            if (!decoded.idUser) {
                const slcUser = await prismaClient_1.prisma.users.findFirst({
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
        }
        else {
            return res.status(401).json({ message: "Token expirado o invalido" });
        }
    }
    catch (err) {
        return res.status(401).json({ message: "Token inválido o expirado" });
    }
};
exports.MiddleAuthRoute = MiddleAuthRoute;
/** Auth opcional: si hay token válido setea req.idUser; si no, continúa (p. ej. retorno de Mercado Pago). */
const MiddleAuthRouteOptional = async (req, res, next) => {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith("Bearer ")) {
        return next();
    }
    const token = authHeader.split(" ")[1];
    if (!token ||
        token === "null" ||
        token === "undefined" ||
        token === "false") {
        return next();
    }
    try {
        const secret = process.env.KEY_JWT || "";
        const decoded = jsonwebtoken_1.default.verify(token, secret);
        if (decoded?.idUser) {
            req.idUser = decoded.idUser;
        }
        else if (decoded?.email) {
            const slcUser = await prismaClient_1.prisma.users.findFirst({
                where: { email: decoded.email },
                select: { idUser: true },
            });
            req.idUser = slcUser?.idUser;
        }
    }
    catch {
        // Token inválido o expirado: no bloquear (lookup por paymentId/preferenceId)
    }
    next();
};
exports.MiddleAuthRouteOptional = MiddleAuthRouteOptional;
//# sourceMappingURL=index.middleware.js.map