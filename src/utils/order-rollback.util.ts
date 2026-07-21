import { prisma } from "../db/prismaClient";

export const rollbackCreatedOrder = async (orderId: number) => {
  try {
    // await prisma.techsmart_guides.deleteMany({ where: { idOrder: BigInt(orderId) } }).catch(() => {});
    // await prisma.techsmart_orders.deleteMany({ where: { idOrder: BigInt(orderId) } }).catch(() => {});
    // await prisma.sales.deleteMany({ where: { orderId: BigInt(orderId) } });
    // await prisma.shipments.deleteMany({ where: { orderId: BigInt(orderId) } });
    // await prisma.order.delete({ where: { idOrder: BigInt(orderId) } });
    console.log(`[rollback] (DESACTIVADO) Order ${orderId} rollback would have triggered here.`);
  } catch (error) {
    console.error(`[rollback] Failed to rollback order ${orderId}:`, error);
  }
};
