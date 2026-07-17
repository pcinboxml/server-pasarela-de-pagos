"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.MiddleAdminRoute = void 0;
const prismaClient_1 = require("../db/prismaClient");
const index_middleware_1 = require("./index.middleware");
exports.MiddleAdminRoute = [
    index_middleware_1.MiddleAuthRoute,
    async (req, res, next) => {
        try {
            const user = await prismaClient_1.prisma.users.findFirst({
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
        }
        catch (error) {
            return res.status(500).json({
                ok: false,
                message: "No se pudo validar el rol de administrador",
                error: error.message,
            });
        }
    },
];
//# sourceMappingURL=requireAdmin.middleware.js.map