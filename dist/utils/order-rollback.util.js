"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.rollbackCreatedOrder = void 0;
const prismaClient_1 = require("../db/prismaClient");
const rollbackCreatedOrder = async (orderId) => {
    try {
        await prismaClient_1.prisma.techsmart_guides.deleteMany({ where: { idOrder: BigInt(orderId) } }).catch(() => { });
        await prismaClient_1.prisma.techsmart_orders.deleteMany({ where: { idOrder: BigInt(orderId) } }).catch(() => { });
        await prismaClient_1.prisma.shipments.deleteMany({ where: { orderId: BigInt(orderId) } });
        await prismaClient_1.prisma.sales.deleteMany({ where: { orderId: BigInt(orderId) } });
        await prismaClient_1.prisma.order.delete({ where: { idOrder: BigInt(orderId) } });
        console.log(`[rollback] Order ${orderId} has been successfully deleted due to an error.`);
    }
    catch (error) {
        console.error(`[rollback] Failed to rollback order ${orderId}:`, error);
    }
};
exports.rollbackCreatedOrder = rollbackCreatedOrder;
//# sourceMappingURL=order-rollback.util.js.map