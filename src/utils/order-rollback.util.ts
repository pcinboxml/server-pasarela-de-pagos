import { prisma } from "../db/prismaClient";

export const rollbackCreatedOrder = async (orderId: number) => {
  try {
    await prisma.techsmart_guides.deleteMany({ where: { idOrder: BigInt(orderId) } }).catch(() => {});
    await prisma.techsmart_orders.deleteMany({ where: { idOrder: BigInt(orderId) } }).catch(() => {});
    await prisma.shipments.deleteMany({ where: { orderId: BigInt(orderId) } });
    await prisma.sales.deleteMany({ where: { orderId: BigInt(orderId) } });
    await prisma.order.delete({ where: { idOrder: BigInt(orderId) } });
    console.log(`[rollback] Order ${orderId} has been successfully deleted due to an error.`);
  } catch (error) {
    console.error(`[rollback] Failed to rollback order ${orderId}:`, error);
  }
};
