import { PrismaClient } from "@prisma/client";

const ORDER_ID = 396;
const RESTORED_UPDATED_AT = new Date("2026-07-01T20:06:04.000Z");

const prisma = new PrismaClient();

async function main() {
  const before = await prisma.order.findUnique({
    where: { idOrder: ORDER_ID },
    select: { idOrder: true, status: true, updatedAt: true },
  });

  if (!before) {
    throw new Error(`Orden ${ORDER_ID} no encontrada`);
  }

  const after = await prisma.order.update({
    where: { idOrder: ORDER_ID },
    data: { updatedAt: RESTORED_UPDATED_AT },
    select: { idOrder: true, status: true, updatedAt: true },
  });

  console.log("Orden", ORDER_ID, "restaurada");
  console.log("updatedAt anterior:", before.updatedAt?.toISOString() ?? null);
  console.log("updatedAt restaurado:", after.updatedAt?.toISOString() ?? null);
}

main()
  .catch((error) => {
    console.error(error);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
