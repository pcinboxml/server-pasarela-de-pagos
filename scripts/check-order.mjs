import dotenv from "dotenv";
import { PrismaClient } from "@prisma/client";

dotenv.config({ path: ".env.local" });
const prisma = new PrismaClient();

const orderId = Number(process.argv[2] || 389);

try {
  const order = await prisma.order.findFirst({
    where: { idOrder: orderId },
    include: {
      sales: {
        select: {
          idSale: true,
          status: true,
          productId: true,
          quantity: true,
        },
      },
    },
  });
  console.log(JSON.stringify(order, (_, v) => (typeof v === "bigint" ? v.toString() : v), 2));
} finally {
  await prisma.$disconnect();
}
