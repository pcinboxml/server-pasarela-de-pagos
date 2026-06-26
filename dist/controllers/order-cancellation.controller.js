"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.cancelOrder = exports.canCancelOrder = void 0;
const order_cancellation_executor_1 = require("../services/order-cancellation.executor");
const order_cancellation_service_1 = require("../services/order-cancellation.service");
const canCancelOrder = async (req, res) => {
    try {
        const { idOrder } = req.body;
        if (!idOrder) {
            return res.status(400).json({
                ok: false,
                message: "Falta el idOrder en el body",
            });
        }
        const result = await (0, order_cancellation_service_1.getOrderCancellationStatus)(Number(idOrder), Number(req.idUser));
        if (!result) {
            return res.status(404).json({
                ok: false,
                message: `Orden ${idOrder} no encontrada`,
            });
        }
        return res.status(200).json({
            ok: true,
            message: "OK",
            data: result,
        });
    }
    catch (error) {
        return res.status(500).json({
            ok: false,
            message: "Error interno del servidor",
            error: error.message,
        });
    }
};
exports.canCancelOrder = canCancelOrder;
const cancelOrder = async (req, res) => {
    try {
        const { idOrder } = req.body;
        const userId = Number(req.idUser);
        if (!idOrder || !userId) {
            return res.status(400).json({
                ok: false,
                message: "Faltan idOrder o sesión de usuario",
            });
        }
        const result = await (0, order_cancellation_executor_1.executeOrderCancellation)({
            idOrder: Number(idOrder),
            userId,
        });
        return res.status(200).json({
            ok: true,
            message: "Compra cancelada correctamente",
            data: {
                data: result,
            },
        });
    }
    catch (error) {
        const statusCode = error.message?.includes("no encontrada") ||
            error.message?.includes("No es posible")
            ? 409
            : 500;
        return res.status(statusCode).json({
            ok: false,
            message: error.message || "No se pudo cancelar la compra",
        });
    }
};
exports.cancelOrder = cancelOrder;
//# sourceMappingURL=order-cancellation.controller.js.map